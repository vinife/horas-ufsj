/** Anexo serializável (o job vai para o Redis como JSON). */
export type OutgoingMailAttachment = {
  filename: string;
  /** Conteúdo em base64 */
  content: string;
  contentType?: string;
};

export type OutgoingMail = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: OutgoingMailAttachment[];
};
