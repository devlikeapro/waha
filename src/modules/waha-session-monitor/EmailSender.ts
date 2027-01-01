import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import * as nodemailer from 'nodemailer';

import { SessionMonitorConfig, SmtpConfig } from './session-monitor.config';

export interface EmailMessage {
  to: string[];
  subject: string;
  text: string;
  html: string;
}

/**
 * Sends emails through any SMTP server (Gmail with an app password, Brevo, Mailjet, OVH, your own...)
 */
@Injectable()
export class EmailSender {
  private transporter: ReturnType<typeof nodemailer.createTransport> | null =
    null;
  private smtp: SmtpConfig | null;

  constructor(
    private config: SessionMonitorConfig,
    @InjectPinoLogger('EmailSender')
    private logger: PinoLogger,
  ) {
    this.smtp = this.config.smtp;
  }

  get configured(): boolean {
    return !!this.smtp;
  }

  get info() {
    if (!this.smtp) {
      return null;
    }
    return {
      host: this.smtp.host,
      port: this.smtp.port,
      secure: this.smtp.secure,
      user: this.smtp.user,
      from: this.smtp.from,
    };
  }

  private getTransporter(): ReturnType<typeof nodemailer.createTransport> {
    if (this.transporter) {
      return this.transporter;
    }
    const smtp = this.smtp;
    let auth = undefined;
    if (smtp.user) {
      auth = { user: smtp.user, pass: smtp.password };
    }
    this.transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: auth,
      tls: { rejectUnauthorized: smtp.rejectUnauthorized },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
    return this.transporter;
  }

  async send(message: EmailMessage): Promise<void> {
    if (!this.smtp) {
      throw new Error(
        'SMTP is not configured - set WAHA_SMTP_HOST (and WAHA_SMTP_USER, WAHA_SMTP_PASSWORD, WAHA_SMTP_FROM)',
      );
    }
    if (message.to.length === 0) {
      throw new Error('No recipients');
    }
    const info = await this.getTransporter().sendMail({
      from: this.smtp.from,
      to: message.to.join(', '),
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    this.logger.info(
      { to: message.to, messageId: info.messageId },
      `Email sent: ${message.subject}`,
    );
  }
}
