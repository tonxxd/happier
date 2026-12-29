<div align="center">
  <img src=".github/lite/icon.png" alt="Happier Lite icon: a white smiling square on a rainbow" width="112" />

  # Happier Lite

  **A simpler [Happier](https://github.com/happier-dev/happier) for Android and Mac.**

  Run Claude Code, Codex and other coding agents on your own computers, and follow them from your phone or your Mac.

  <a href="https://github.com/tonxxd/happier/releases/download/android-lite/Happier-Lite.apk"><b>Download for Android</b></a> ·
  <a href="https://github.com/tonxxd/happier/releases/download/mac-lite/Happier-Lite.dmg"><b>Download for Mac</b></a> ·
  <a href="#set-up">Set up</a> ·
  <a href="#whats-different">What's different</a>
</div>

> [!IMPORTANT]
> This is an **unofficial, personal fork**. It isn't made, reviewed or supported by the Happier team. For the official apps, including iPhone, Windows, Linux and web, go to [happier.dev](https://happier.dev).

<p align="center"><img src=".github/lite/desktop.png" alt="Happier Lite on a Mac: the chat list on the left and an open chat with a table and code on the right" width="100%" /></p>

## What's different

Happier Lite keeps Happier's engine and trims the screens around it.

| | |
| --- | --- |
| **One simple message box** | Just **+**, the model, the microphone and send. Attachments and goals live under **+**. |
| **One list of all models** | Search every model from every agent and account in one place. Picking a model also picks the agent and account it belongs to. |
| **Chats are the home screen** | No bottom tabs and no separate inbox. Status, settings and new chat sit at the top. |
| **Questions above the message box** | When an agent asks something, answer it there and step between questions with the arrows. |
| **Branch from any message** | Copies a Claude or Codex chat up to that message, using the agent's own history instead of a summary. |
| **Mention other chats** | Type `@` to point an agent at another chat, even one on another computer. |
| **Images in the chat** | Pictures an agent mentions appear inline and open full screen. |
| **Dictation** | Speak your message through any OpenAI-compatible transcription server you choose. |

<table>
  <tr>
    <td width="50%"><img src=".github/lite/models.png" alt="The model list, open above the message box" /></td>
    <td width="50%"><img src=".github/lite/mention.png" alt="Typing @ lists other chats and the computer each one runs on" /></td>
  </tr>
  <tr>
    <td align="center">One list of all models</td>
    <td align="center">Mention another chat with <code>@</code></td>
  </tr>
</table>

<p align="center">
  <img src=".github/lite/phone-chats.png" alt="The chat list on a phone" width="32%" />
  &nbsp;&nbsp;
  <img src=".github/lite/phone-chat.png" alt="An open chat on a phone" width="32%" />
</p>

## Set up

### 1. Install the Happier service on your computer

The service runs your agents. Lite works with the official one:

```bash
curl -fsSL https://happier.dev/install | bash
```

Windows and other options are in the [official guide](https://docs.happier.dev/apps/cli).

### 2. Install the app

**Android:** open [Happier-Lite.apk](https://github.com/tonxxd/happier/releases/download/android-lite/Happier-Lite.apk) on your phone and allow the installation.

**Mac (Apple silicon):** open [Happier-Lite.dmg](https://github.com/tonxxd/happier/releases/download/mac-lite/Happier-Lite.dmg) and drag the app to Applications. It's signed with this fork's own certificate and isn't checked by Apple, so macOS blocks it the first time. To allow it, go to **System Settings → Privacy & Security** and choose **Open Anyway**.

Both apps update themselves, and both can sit next to the official Happier app.

### 3. Sign in

Create an account or sign in with an existing one. Lite works with Happier Cloud and with [your own relay](https://docs.happier.dev/self-hosting).

## Good to know

- **Branching from a message** needs the service from this repository. The official one doesn't support it yet.
- **Push notifications** don't work in the Android app yet.
- **Other platforms** aren't built here. Use the official apps with the same account.
- **The [Happier docs](https://docs.happier.dev)** cover everything not listed above, but some screens look different here.

## Build it yourself

The apps are built from the `lite` branch by [`fork-android-apk.yml`](.github/workflows/fork-android-apk.yml) and [`fork-mac-app.yml`](.github/workflows/fork-mac-app.yml). `apps/ui/app.fork.cjs` and `apps/ui/src-tauri/tauri.fork.conf.json` hold the fork's name, icon and update address. To publish your own copy, change those and use your own signing keys.

To build the service with message branching, you need Node, Yarn and Bun:

```bash
yarn install
node scripts/pipeline/release/build-cli-binaries.mjs --channel=stable --version=0.2.28 --targets=linux-x64
```

The `dev` branch is an unchanged copy of the original project.

## Credits

Happier is made by the [Happier team and contributors](https://github.com/happier-dev/happier), and nearly all of this code is theirs. If you find it useful, please [support them](https://github.com/sponsors/happier-dev). Please don't report problems with Lite to them: check first whether the official app has the same problem.

Released under the [MIT License](LICENCE), like the original.
