//! Streams audio and video from a remote computer to the app's own player.
//!
//! The file stays on the remote computer and only the web app can read and decrypt it. The player
//! asks this scheme for byte ranges, each request is passed to the web app, and the bytes it
//! returns answer the player. Playback starts at once, and seeking loads only what is needed.

use crate::raw_ipc::{body_bytes, header};
use serde::Serialize;
use std::{
    borrow::Cow,
    collections::HashMap,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};
use tauri::{
    http::{header as http_header, Request as HttpRequest, Response, StatusCode},
    ipc::Request,
    Emitter, Manager, Runtime, State, UriSchemeContext, UriSchemeResponder,
};

pub const SCHEME: &str = "happier-media";
const READ_EVENT: &str = "desktopMedia://read";
const READ_ID_HEADER: &str = "x-happier-read-id";
/// One answer never holds more than this. The player asks for the rest as it needs it.
const MAX_RESPONSE_BYTES: u64 = 1024 * 1024;

#[derive(Clone)]
struct Source {
    size_bytes: u64,
    mime_type: String,
}

struct PendingRead {
    stream_id: String,
    start: u64,
    end: u64,
    source: Source,
    responder: UriSchemeResponder,
}

#[derive(Default)]
pub struct MediaStreams {
    sources: Mutex<HashMap<String, Source>>,
    reads: Mutex<HashMap<String, PendingRead>>,
    next_read: AtomicU64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadRequest {
    read_id: String,
    stream_id: String,
    offset: u64,
    length: u64,
}

/// The half-open byte range to answer with, or `None` when it lies outside the file.
fn resolve_range(range: Option<&str>, size: u64) -> Option<(u64, u64)> {
    let (start, end) = match range {
        None => (0, size),
        Some(value) => {
            let first = value.trim().strip_prefix("bytes=")?.split(',').next()?.trim();
            let (from, to) = first.split_once('-')?;
            match (from.trim(), to.trim()) {
                ("", suffix) => (size.saturating_sub(suffix.parse().ok()?), size),
                (from, "") => (from.parse().ok()?, size),
                (from, to) => (
                    from.parse().ok()?,
                    to.parse::<u64>().ok()?.saturating_add(1).min(size),
                ),
            }
        }
    };
    (start < end).then(|| (start, end.min(start.saturating_add(MAX_RESPONSE_BYTES))))
}

fn respond_status(responder: UriSchemeResponder, status: StatusCode) {
    let mut response = Response::new(Cow::Borrowed(&[][..]));
    *response.status_mut() = status;
    responder.respond(response);
}

fn respond_bytes(read: PendingRead, bytes: Vec<u8>) {
    if bytes.len() as u64 != read.end - read.start {
        return respond_status(read.responder, StatusCode::INTERNAL_SERVER_ERROR);
    }
    let response = Response::builder()
        .status(StatusCode::PARTIAL_CONTENT)
        .header(http_header::CONTENT_TYPE, read.source.mime_type.as_str())
        .header(http_header::ACCEPT_RANGES, "bytes")
        .header(http_header::CONTENT_LENGTH, bytes.len())
        .header(
            http_header::CONTENT_RANGE,
            format!("bytes {}-{}/{}", read.start, read.end - 1, read.source.size_bytes),
        )
        .header(http_header::CACHE_CONTROL, "no-store")
        .header(http_header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(Cow::Owned(bytes));
    match response {
        Ok(response) => read.responder.respond(response),
        Err(_) => respond_status(read.responder, StatusCode::INTERNAL_SERVER_ERROR),
    }
}

pub fn handle_request<R: Runtime>(
    context: UriSchemeContext<'_, R>,
    request: HttpRequest<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app = context.app_handle();
    let streams = app.state::<MediaStreams>();
    let stream_id = request.uri().path().trim_start_matches('/').to_string();
    let source = streams
        .sources
        .lock()
        .ok()
        .and_then(|sources| sources.get(&stream_id).cloned());
    let Some(source) = source else {
        return respond_status(responder, StatusCode::NOT_FOUND);
    };
    let range = request
        .headers()
        .get(http_header::RANGE)
        .and_then(|value| value.to_str().ok());
    let Some((start, end)) = resolve_range(range, source.size_bytes) else {
        return respond_status(responder, StatusCode::RANGE_NOT_SATISFIABLE);
    };

    let read_id = streams.next_read.fetch_add(1, Ordering::Relaxed).to_string();
    let event = ReadRequest {
        read_id: read_id.clone(),
        stream_id: stream_id.clone(),
        offset: start,
        length: end - start,
    };
    match streams.reads.lock() {
        Ok(mut reads) => {
            reads.insert(
                read_id.clone(),
                PendingRead { stream_id, start, end, source, responder },
            );
        }
        Err(_) => return respond_status(responder, StatusCode::INTERNAL_SERVER_ERROR),
    }
    if app.emit_to("main", READ_EVENT, event).is_err() {
        if let Some(read) = streams.take_read(&read_id) {
            respond_status(read.responder, StatusCode::INTERNAL_SERVER_ERROR);
        }
    }
}

impl MediaStreams {
    fn take_read(&self, read_id: &str) -> Option<PendingRead> {
        self.reads.lock().ok()?.remove(read_id)
    }
}

#[tauri::command(async)]
pub fn desktop_media_stream_open(
    streams: State<'_, MediaStreams>,
    stream_id: String,
    size_bytes: u64,
    mime_type: String,
) -> Result<(), String> {
    streams
        .sources
        .lock()
        .map_err(|error| error.to_string())?
        .insert(stream_id, Source { size_bytes, mime_type });
    Ok(())
}

/// Answers one read with the bytes in the request body.
#[tauri::command(async)]
pub fn desktop_media_stream_respond(
    request: Request<'_>,
    streams: State<'_, MediaStreams>,
) -> Result<(), String> {
    let Some(read) = streams.take_read(header(&request, READ_ID_HEADER)?) else {
        return Ok(());
    };
    match body_bytes(&request) {
        Ok(bytes) => respond_bytes(read, bytes.into_owned()),
        Err(_) => respond_status(read.responder, StatusCode::INTERNAL_SERVER_ERROR),
    }
    Ok(())
}

#[tauri::command(async)]
pub fn desktop_media_stream_fail(streams: State<'_, MediaStreams>, read_id: String) {
    if let Some(read) = streams.take_read(&read_id) {
        respond_status(read.responder, StatusCode::BAD_GATEWAY);
    }
}

#[tauri::command(async)]
pub fn desktop_media_stream_close(
    streams: State<'_, MediaStreams>,
    stream_id: String,
) -> Result<(), String> {
    streams
        .sources
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&stream_id);
    let mut reads = streams.reads.lock().map_err(|error| error.to_string())?;
    let open: Vec<String> = reads
        .iter()
        .filter(|(_, read)| read.stream_id == stream_id)
        .map(|(read_id, _)| read_id.clone())
        .collect();
    let closed: Vec<PendingRead> = open.iter().filter_map(|id| reads.remove(id)).collect();
    drop(reads);
    for read in closed {
        respond_status(read.responder, StatusCode::GONE);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{resolve_range, MAX_RESPONSE_BYTES};

    #[test]
    fn answers_the_ranges_a_player_asks_for() {
        let size = 10 * MAX_RESPONSE_BYTES;
        assert_eq!(resolve_range(Some("bytes=0-1"), size), Some((0, 2)));
        assert_eq!(resolve_range(Some("bytes=5-"), 10), Some((5, 10)));
        assert_eq!(resolve_range(Some("bytes=-4"), 10), Some((6, 10)));
        assert_eq!(resolve_range(Some("bytes=8-99"), 10), Some((8, 10)));
        assert_eq!(
            resolve_range(Some(&format!("bytes=0-{}", size - 1)), size),
            Some((0, MAX_RESPONSE_BYTES))
        );
        assert_eq!(resolve_range(None, 10), Some((0, 10)));
    }

    #[test]
    fn refuses_ranges_outside_the_file() {
        assert_eq!(resolve_range(Some("bytes=10-"), 10), None);
        assert_eq!(resolve_range(Some("bytes=0-1"), 0), None);
        assert_eq!(resolve_range(Some("bytes=x-1"), 10), None);
        assert_eq!(resolve_range(Some("items=0-1"), 10), None);
    }
}
