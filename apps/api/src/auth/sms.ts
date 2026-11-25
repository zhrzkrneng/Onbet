/** SMS delivery. A real provider (e.g. an Iranian SMS gateway) implements this later. */
export interface SmsSender {
  sendOtp(phone: string, code: string): Promise<void>;
}

/** Development sender: writes the code to the server log. */
export class ConsoleSmsSender implements SmsSender {
  constructor(private readonly log: (msg: string) => void = console.log) {}
  async sendOtp(phone: string, code: string): Promise<void> {
    this.log(`[dev-sms] OTP for ${phone}: ${code}`);
  }
}

/** Test sender: remembers the last code per phone. */
export class MemorySmsSender implements SmsSender {
  readonly sent = new Map<string, string>();
  async sendOtp(phone: string, code: string): Promise<void> {
    this.sent.set(phone, code);
  }
}
