import { describe, expect, it } from "vitest";
import {
  beginChatSession,
  cancelChatSession,
  endChatSession,
} from "../../src/ai/chat-session";

describe("chat-session", () => {
  it("beginChatSession aborts previous active session", () => {
    const first = beginChatSession();
    let firstAborted = false;
    first.setAbortHandler(() => {
      firstAborted = true;
    });

    const second = beginChatSession();

    expect(firstAborted).toBe(true);
    expect(first.isAborted()).toBe(true);
    expect(second.isAborted()).toBe(false);
    expect(cancelChatSession()).toBe(true);
    endChatSession(second.id);
  });

  it("cancelChatSession aborts active session", () => {
    const s = beginChatSession();
    expect(s.isAborted()).toBe(false);
    expect(cancelChatSession(s.id)).toBe(true);
    expect(s.isAborted()).toBe(true);
    endChatSession(s.id);
  });

  it("cancelChatSession returns false when no session", () => {
    expect(cancelChatSession()).toBe(false);
  });
});
