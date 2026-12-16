// Branded HTML for the lead email, in the iamlespa.com style (dark, green accents).
// Table layout and inline styles so it renders in Gmail, Outlook and Apple Mail.

const KIND_LABELS = {
  project: "New project",
  job_offer: "Job offer",
  call_request: "Call request",
  other: "General enquiry",
};

export function kindLabel(kind) {
  return KIND_LABELS[kind] || "Enquiry";
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// A link to answer the visitor: email if it looks like one, otherwise WhatsApp.
export function replyLink(contact) {
  const c = String(contact || "").trim();
  if (c.includes("@")) return { href: `mailto:${encodeURIComponent(c).replace(/%40/g, "@")}`, label: "Reply by email" };
  const digits = c.replace(/\D/g, "");
  if (digits.length >= 8) return { href: `https://wa.me/${digits}`, label: "Reply on WhatsApp" };
  return null;
}

function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso || "";
  return d.toLocaleString("en-GB", { timeZone: "Africa/Douala", dateStyle: "medium", timeStyle: "short" }) + " (Douala)";
}

export function renderLeadHtml(lead) {
  const font = "'IBM Plex Sans',Segoe UI,Helvetica,Arial,sans-serif";
  const display = "'Saira',Segoe UI,Helvetica,Arial,sans-serif";
  const rows = [
    ["Name", lead.name],
    ["Contact", lead.contact],
    ["Wants", kindLabel(lead.kind)],
    ["Budget", lead.budget || "Not given"],
    ["Timeline", lead.timeline || "Not given"],
    ["Channel", lead.channel],
    ["Received", formatDate(lead.received_at)],
  ]
    .map(
      ([k, v]) => `
              <tr>
                <td style="padding:10px 0;border-bottom:1px solid #22302a;width:110px;vertical-align:top;font:500 13px/1.5 ${font};color:#9aa5a0;text-transform:uppercase;letter-spacing:.06em;">${k}</td>
                <td style="padding:10px 0;border-bottom:1px solid #22302a;vertical-align:top;font:400 15px/1.5 ${font};color:#e7ece9;">${escapeHtml(v)}</td>
              </tr>`
    )
    .join("");
  const reply = replyLink(lead.contact);
  const button = reply
    ? `
          <tr>
            <td style="padding:8px 32px 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                <td style="border-radius:8px;background:#2fa86a;">
                  <a href="${escapeHtml(reply.href)}" style="display:inline-block;padding:12px 22px;font:600 15px/1 ${font};color:#0e1110;text-decoration:none;border-radius:8px;">${reply.label}</a>
                </td>
              </tr></table>
            </td>
          </tr>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>New lead from Lexa</title>
<!--[if mso]><style>table,td,a{font-family:Segoe UI,Arial,sans-serif !important;}</style><![endif]-->
</head>
<body style="margin:0;padding:0;background:#0e1110;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(lead.name)} wants: ${escapeHtml(kindLabel(lead.kind))}. ${escapeHtml(String(lead.need || "").slice(0, 90))}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0e1110;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
          <tr>
            <td style="padding:0 4px 20px;">
              <span style="font:700 22px/1 ${display};color:#e7ece9;letter-spacing:.14em;">LESPA</span>
              <span style="font:500 13px/1 ${font};color:#2fa86a;padding-left:8px;">Lexa lead alert</span>
            </td>
          </tr>
          <tr>
            <td style="background:#141a17;border:1px solid #22302a;border-top:4px solid #2fa86a;border-radius:12px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="padding:32px 32px 8px;">
                    <div style="display:inline-block;padding:4px 10px;border-radius:999px;background:#0d6d2b;font:600 12px/1.4 ${font};color:#e7ece9;letter-spacing:.04em;">${escapeHtml(kindLabel(lead.kind))}</div>
                    <h1 style="margin:16px 0 6px;font:700 26px/1.25 ${display};color:#e7ece9;">New lead: ${escapeHtml(lead.name)}</h1>
                    <p style="margin:0;font:400 15px/1.6 ${font};color:#9aa5a0;">Lexa just captured a visitor who wants to work with you.</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:20px 32px 4px;">
                    <div style="font:500 13px/1.5 ${font};color:#9aa5a0;text-transform:uppercase;letter-spacing:.06em;">What they need</div>
                    <div style="margin-top:8px;padding:16px 18px;background:#0e1110;border-left:3px solid #2fa86a;border-radius:6px;font:400 16px/1.6 ${font};color:#e7ece9;white-space:pre-wrap;">${escapeHtml(lead.need)}</div>
                  </td>
                </tr>
                <tr>
                  <td style="padding:16px 32px 16px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}
                    </table>
                  </td>
                </tr>${button}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 4px 0;font:400 12px/1.6 ${font};color:#6f7a75;">
              Sent by Lexa, the AI assistant at <a href="https://ai.iamlespa.com" style="color:#2fa86a;text-decoration:none;">ai.iamlespa.com</a>. This lead is also saved in the Lexa logs.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
