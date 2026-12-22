import { describe, expect, it } from 'vitest';
import { SseParser } from './SseParser';

const STREAM =
  ': ping\r\n\r\nevent: message.delta\r\ndata: {"text":"a"}\r\n\r\nevent: x\ndata: 1\ndata: 2\n\n';
const MESSAGES = [
  { event: 'message.delta', data: '{"text":"a"}' },
  { event: 'x', data: '1\n2' },
];

describe('SseParser', () => {
  it('reads events, joins data lines and skips comments', () => {
    expect(new SseParser().push(STREAM)).toEqual(MESSAGES);
  });

  it('gives the same result wherever the stream is split', () => {
    for (let at = 1; at < STREAM.length; at++) {
      const parser = new SseParser();
      const messages = [...parser.push(STREAM.slice(0, at)), ...parser.push(STREAM.slice(at))];
      expect(messages).toEqual(MESSAGES);
    }
  });

  it('works one character at a time', () => {
    const parser = new SseParser();
    expect([...STREAM].flatMap((character) => parser.push(character))).toEqual(MESSAGES);
  });

  it('keeps an unfinished event to itself', () => {
    expect(new SseParser().push('event: x\ndata: 1\n')).toEqual([]);
  });
});
