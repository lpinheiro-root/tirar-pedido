import { getPool } from '@/lib/sqlserver';
import { EMAIL_COBRANCA } from './modelo';

/** E-mails do cadastro do cliente no ORGM (Contas.ContInternetEMail, EmailNFE e contatos). Só leitura. */
export async function buscarEmailsOrgm(codigos: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const cods = Array.from(new Set(codigos.filter(Boolean)));
  if (!cods.length) return out;
  const pool = await getPool();
  for (let i = 0; i < cods.length; i += 500) {
    const lote = cods.slice(i, i + 500).map((c) => `'${c.replace(/'/g, "''")}'`).join(',');
    const { recordset } = await pool.request().query(`
      SELECT RTRIM(c.ContaID) AS cod, RTRIM(ISNULL(c.ContInternetEMail, '')) AS e1, RTRIM(ISNULL(c.EmailNFE, '')) AS e2,
        ISNULL(STUFF((SELECT '; ' + RTRIM(k.Email) FROM dbo.ContasContatos k
          WHERE k.ContaID = c.ContaID AND NULLIF(RTRIM(k.Email), '') IS NOT NULL FOR XML PATH('')), 1, 2, ''), '') AS e3
      FROM dbo.Contas c WHERE RTRIM(c.ContaID) IN (${lote})`);
    for (const r of recordset as { cod: string; e1: string; e2: string; e3: string }[]) {
      // o e-mail principal do cadastro; se não tiver, o da NF-e; se não tiver, os dos contatos
      const e = [r.e1, r.e2, r.e3].find((x) => x && x.includes('@')) ?? '';
      out.set(r.cod, e);
    }
  }
  return out;
}

export function emailConfigurado() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD);
}

let transporte: import('nodemailer').Transporter | null = null;

/** Manda um e-mail de cobrança: para o cliente, com cópia e resposta para o e-mail da cobrança. */
export async function enviarCobranca(para: string[], assunto: string, html: string, copias: string[] = []) {
  if (!emailConfigurado()) throw new Error('Envio de e-mail não configurado no servidor (SMTP).');
  const { default: nodemailer } = await import('nodemailer');
  transporte ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
  });
  await transporte.sendMail({
    from: `Natuhair Cobrança <${process.env.SMTP_USER}>`,
    to: para.join(', '),
    cc: [EMAIL_COBRANCA, ...copias.filter((e) => e !== EMAIL_COBRANCA && !para.includes(e))].join(', '),
    replyTo: EMAIL_COBRANCA,
    subject: assunto,
    html,
  });
}
