import { sendMerchantStatusEmail, type EmailDeliveryStatus } from "./emailService.server";

type Note = { id: string; recipient: string; kind: string; merchant_id: string };
export type EmailResult = {
  status: EmailDeliveryStatus;
  providerMessageId?: string | null;
  error?: string;
};

/** Sends the approval / rejection / suspension email for one merchant decision. */
export async function notifyMerchantDecision(note: Note): Promise<EmailResult> {
  const res = await sendMerchantStatusEmail(note);
  return {
    status: res.status,
    providerMessageId: res.providerMessageId,
    error: res.error,
  };
}
