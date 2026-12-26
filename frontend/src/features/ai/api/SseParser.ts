export interface SseMessage {
  event: string;
  data: string;
}

export class SseParser {
  private buffer = '';
  private event = '';
  private data: string[] = [];

  push(chunk: string): SseMessage[] {
    this.buffer += chunk;
    const messages: SseMessage[] = [];
    for (;;) {
      const lineBreak = /\r\n|\n|\r/.exec(this.buffer);
      if (!lineBreak) break;
      const end = lineBreak.index + lineBreak[0].length;

      if (lineBreak[0] === '\r' && end === this.buffer.length) break;

      const message = this.readLine(this.buffer.slice(0, lineBreak.index));
      if (message) messages.push(message);
      this.buffer = this.buffer.slice(end);
    }
    return messages;
  }

  private readLine(line: string): SseMessage | null {
    if (line === '') return this.finishMessage();

    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
    if (field === 'event') this.event = value;
    if (field === 'data') this.data.push(value);
    return null;
  }

  private finishMessage(): SseMessage | null {
    const message = { event: this.event || 'message', data: this.data.join('\n') };
    const hasData = this.data.length > 0;
    this.event = '';
    this.data = [];
    return hasData ? message : null;
  }
}
