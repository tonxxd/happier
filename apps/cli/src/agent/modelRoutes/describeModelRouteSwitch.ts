import type { ModelRouteFailureReasonV1 } from '@happier-dev/protocol';

import type { ModelRouteAnswer } from './startModelRouter';

function describeFailure(reason: ModelRouteFailureReasonV1 | null): string {
  switch (reason) {
    case 'no_reply': return "didn't reply in time";
    case 'http_error': return 'returned an error';
    case 'invalid_reply': return 'sent an unusable reply';
    case 'missing_key': return 'has no key on this computer';
    case 'connection_failed': return "couldn't be reached";
    case null: return "isn't responding right now";
  }
}

/** Turns answers into chat notes: one when another provider takes over, one when the first is back. */
export function createModelRouteSwitchNotes(): (answer: ModelRouteAnswer) => string | null {
  let lastProviderId: string | null = null;
  return ({ provider, passedOver }) => {
    const previous = lastProviderId;
    lastProviderId = provider.id;
    if (previous === provider.id) return null;
    const first = passedOver[0];
    if (!first) return previous === null ? null : `${provider.name} is answering again.`;
    return `Answered by ${provider.name}: ${first.provider.name} ${describeFailure(first.reason)}.`;
  };
}
