/**
 * PDF Generator for the IYT Parent Authorization & Contract Form.
 *
 * Generates a 7-page HTML document that mirrors the official
 * Interactive Health, LLC contract, then converts it to PDF via expo-print.
 */
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as MailComposer from 'expo-mail-composer';
import { format } from 'date-fns';
import type { ParentForm } from '../types';
import { IYT_COMPANY_EMAIL, MONTH_NAMES } from '../constants';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Escape user-supplied text before interpolating into HTML to prevent XSS / corrupt PDFs. */
function escapeHtml(unsafe: string): string {
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function renderSignatureSVG(pathData: string | null, width = 250, height = 60): string {
  if (!pathData) {
    return `<div style="width:${width}px;height:${height}px;border-bottom:1px solid #000;"></div>`;
  }
  const paths = pathData.split('|').filter((p) => p.trim());
  return `
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="border-bottom:1px solid #000;">
      ${paths.map((p) => `<path d="${p}" stroke="#000" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}
    </svg>`;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return '';
  try {
    return format(new Date(iso), "MMMM d, yyyy 'at' h:mm:ss a");
  } catch {
    return iso;
  }
}


// ---------------------------------------------------------------------------
// HTML generation
// ---------------------------------------------------------------------------

export function generateFormHTML(form: ParentForm): string {
  const now = new Date();
  const todayDay = String(now.getDate());
  const todayMonth = MONTH_NAMES[now.getMonth()];
  const todayYear = String(now.getFullYear());

  const guardianName = escapeHtml(form.legal_guardian_name || '');
  const youthName = escapeHtml(form.youth_name || '');
  const clientName = escapeHtml(form.client_name || form.legal_guardian_name || '');
  const clientPrintedName = escapeHtml(form.client_printed_name || form.legal_guardian_name || '');
  const facilityName = escapeHtml(form.facility_name || '');
  const facilityLocation = escapeHtml(form.facility_location || '');

  // Parse DOB — stored as a single date string (YYYY-MM-DD or similar)
  let dobDisplay = '________ day of ____________, ______';
  if (form.youth_dob) {
    try {
      const d = new Date(form.youth_dob);
      dobDisplay = `${d.getDate()} day of ${MONTH_NAMES[d.getMonth()]}, ${d.getFullYear()}`;
    } catch {
      dobDisplay = form.youth_dob;
    }
  }

  const completionTimestamp = formatTimestamp(form.completed_at);
  const authSignedTimestamp = formatTimestamp(form.authorization_signed_at);
  const contractSignedTimestamp = formatTimestamp(form.contract_signed_at);

  const emailsList: string[] = [];
  emailsList.push(IYT_COMPANY_EMAIL);
  if (form.send_to_guardian && form.guardian_email) {
    emailsList.push(form.guardian_email);
  }
  if (form.additional_emails) {
    emailsList.push(...form.additional_emails.filter((e) => e.trim()));
  }

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
  @page { margin: 0.75in 1in; size: letter; }
  body { font-family: 'Times New Roman', Times, serif; font-size: 11pt; line-height: 1.5; color: #000; margin: 0; padding: 0; }
  .page { page-break-after: always; }
  .page:last-child { page-break-after: auto; }
  .header { text-align: center; margin-bottom: 20px; }
  .company-name { font-size: 14pt; font-weight: bold; }
  .form-title { font-size: 12pt; font-weight: bold; margin-top: 5px; }
  .paragraph { text-align: justify; margin-bottom: 15px; }
  .fill-line { border-bottom: 1px solid #000; display: inline-block; min-width: 150px; padding: 0 5px; }
  .signature-label { margin-top: 5px; font-size: 10pt; }
  .field-row { margin: 10px 0; }
  .underline { border-bottom: 1px solid #000; display: inline-block; min-width: 300px; }
  .numbered-paragraph { margin-bottom: 12px; text-align: justify; }
  .lettered-item { margin-left: 20px; margin-bottom: 10px; text-align: justify; }
  .page-number { text-align: right; font-size: 10pt; margin-top: 20px; }
  .bold-note { font-weight: bold; margin: 20px 0; }
  .timestamp-note { font-size: 9pt; color: #333; font-style: italic; margin-top: 3px; }
  .completion-box { margin-top: 30px; padding: 15px; border: 2px solid #000; text-align: center; }
</style>
</head>
<body>

<!-- PAGE 1: Authorization Form -->
<div class="page">
  <div class="header">
    <div class="company-name">Interactive Health, LLC</div>
    <div class="form-title">TRANSPORTATION OF YOUTH AUTHORIZATION FORM</div>
  </div>
  <div class="paragraph">
    <span class="fill-line">${guardianName}</span>, hereinafter referred to as Legal Guardian, hereby contracts Interactive Health, LLC, hereinafter referred to as Agency, to provide the following services: Transport and custody of <span class="fill-line">${youthName}</span>, with their Date of Birth being the ${dobDisplay},
  </div>
  <div class="paragraph">
    Legal Guardian affirms that he/she is the permanent legal custodian and caregiver of Youth and that Youth is under the authority of Legal Guardian. Legal Guardian appoints Agency to stand in as custodian of Youth in all matters related to the location, care, custody, and transportation of Youth and grants to Agency a temporary power of attorney and temporary guardianship in all matters relative to the care and custody of Youth during the course of Agency&rsquo;s contact and transportation of Youth. Agency has the authority, herein granted by Legal Guardian, to escort and maintain custody of Youth until such time as Youth can safely be delivered to a location designated by Legal Guardian. Legal Guardian grants to Agency all necessary authority to act on behalf of Legal Guardian, including the use of force to restrain Youth, if deemed necessary in Agency&rsquo;s sole discretion, to assure Youth&rsquo;s safety or the safety of Agency&rsquo;s agents. All rights and authority herein granted to Agency shall extend to any and all persons appointed by Agency. Any facsimile or photocopy of this document shall have the same legal authority and acceptance as the original.
  </div>
  <div class="paragraph">
    Signed and sealed on this <span class="fill-line" style="min-width:50px;">${todayDay}</span> day of <span class="fill-line" style="min-width:100px;">${todayMonth}</span>, ${todayYear}.
  </div>
  <div style="margin-top:30px;">
    <div style="margin-bottom:20px;">
      <span class="fill-line" style="min-width:250px;">${guardianName}</span><br>
      <span class="signature-label">Legal Guardian(s) printed name</span>
    </div>
    <div style="margin-bottom:20px;">
      ${renderSignatureSVG(form.authorization_signature)}<br>
      <span class="signature-label">Legal Guardian(s) signature</span>
      <div class="timestamp-note">Electronically signed: ${authSignedTimestamp}</div>
    </div>
    <div class="field-row">Relationship of Legal Guardian to Youth: <span class="fill-line">${escapeHtml(form.relationship_to_youth || '')}</span></div>
    <div class="field-row">Address: <span class="fill-line" style="min-width:400px;">${escapeHtml(form.address || '')}</span></div>
    <div class="field-row">Telephone numbers (please list all phone numbers we can use to contact you during the transport):<br><span class="fill-line" style="min-width:400px;">${escapeHtml(form.phone_numbers || '')}</span></div>
  </div>
  <div class="page-number">1</div>
</div>

<!-- PAGE 2: Medical & Additional Info -->
<div class="page">
  <div class="paragraph">Subject&rsquo;s medical history, as it relates to any health conditions, allergies, needs or risks:<br><span class="fill-line" style="min-width:100%;display:block;min-height:40px;">${escapeHtml(form.medical_history || '')}</span></div>
  <div class="field-row">How were you referred/did you hear about our services? <span class="fill-line">${escapeHtml(form.referral_source || '')}</span><br><em>(Name/Organization?)</em></div>
  <div class="paragraph" style="margin-top:20px;">Insurance information (in case of emergency):<br><br>Provider: <span class="fill-line">${escapeHtml(form.insurance_provider || '')}</span><br><br>Policy number: <span class="fill-line" style="min-width:150px;">${escapeHtml(form.policy_number || '')}</span><br><br>Telephone number: <span class="fill-line">${escapeHtml(form.insurance_phone || '')}</span></div>
  <div class="paragraph" style="margin-top:20px;">Agency signature:<br>${renderSignatureSVG(form.agency_signature, 300, 60)}</div>
  <div class="bold-note">Please attach a separate sheet of paper to include: any additional information for the authorization form; information regarding Youth&rsquo;s personal interests (sports, music, hobbies, etc.); and any information regarding whether or not Youth has any history of threatening or exhibiting violence towards self or others, history of drugs, etc.</div>
  ${form.personal_interests || form.behavioral_history || form.additional_info ? `
  <div class="paragraph" style="margin-top:20px;padding:10px;border:1px solid #ccc;">
    <strong>Additional Information Provided:</strong><br><br>
    ${form.personal_interests ? `<strong>Personal Interests:</strong> ${escapeHtml(form.personal_interests)}<br><br>` : ''}
    ${form.behavioral_history ? `<strong>Behavioral History:</strong> ${escapeHtml(form.behavioral_history)}<br><br>` : ''}
    ${form.additional_info ? `<strong>Other Notes:</strong> ${escapeHtml(form.additional_info)}` : ''}
  </div>` : ''}
  <div class="paragraph" style="margin-top:30px;">---Contract For Services Continued on the Following Page</div>
  <div class="page-number">2</div>
</div>

<!-- PAGE 3: Contract for Transport Services -->
<div class="page">
  <div class="header"><div class="form-title">CONTRACT FOR TRANSPORT SERVICES</div></div>
  <div class="paragraph">Interactive Health, LLC, a Texas Limited Liability Company, hereinafter referred to as Interactive, and <span class="fill-line">${clientName}</span>, the undersigned client, hereinafter referred to as Client, hereby agree and contract for certain private investigations and/or services according to the terms of this contract.</div>
  <div class="numbered-paragraph"><strong>1.</strong> The Client hereby retains and authorizes Interactive to transport the youth known as <span class="fill-line">${youthName}</span>, hereinafter referred to as Youth, to the following program facility, <span class="fill-line">${facilityName}</span> located in <span class="fill-line">${facilityLocation}</span> that Client selected. Client shall provide Interactive with copies of all admission paperwork related to Youth&rsquo;s stay at the facility, including any confirmation numbers/acceptance of admission paperwork.</div>
  <div class="numbered-paragraph"><strong>2.</strong> Interactive will exercise all reasonable care when transporting Youth. However, Client understands and agrees that the transportation of at-risk youth is not something that can be reasonably predicted and sometimes requires that the transporting agents use a reasonable amount of force to restrain the Youth for both the Youth&rsquo;s safety, and the transporting agents&rsquo; safety. Client expressly and unconditionally grants to Interactive and any agents/employees used by Interactive the right to use their discretion when transporting Youth, with the express understanding and consent that said discretion could involve the reasonable use of force or restraint.</div>
  <div class="numbered-paragraph"><strong>3.</strong> Interactive covenants that when transporting Youth, it will use two-person teams for said transportation. Client agrees and understands that the &ldquo;lead&rdquo; member of the transportation team is the person whom Client will contact in the event of any emergencies. Should the facility designated by Client cancel the reservation after Interactive has taken custody of Youth, Client will contact both Interactive, at the number and email address set forth below, as well as the &ldquo;lead&rdquo; member to advise them of the cancellation and Client&rsquo;s intention concerning the transport.</div>
  <div class="numbered-paragraph"><strong>4.</strong> Interactive and Client agree that:</div>
  <div class="lettered-item"><strong>A.</strong> The fee paid by Client to transport will be in itinerary or via Paypal. Said fee does not include any necessary and customary out-of-pocket expenses incurred by Interactive directly related to the transportation of Youth.</div>
  <div class="lettered-item"><strong>B.</strong> Client will reimburse Interactive for all lodging and meal expenses incurred that are related to the transportation of Youth, including any such costs incurred by the transport team in returning to Texas. Interactive and Client agree that for purposes of this Agreement, lodging at a mid-level Hilton hotel or Sheraton, or similar type chain is reasonable because of the safety issues involved with the transportation of Youth. The</div>
  <div class="page-number">3</div>
</div>

<!-- PAGE 4: Contract continued -->
<div class="page">
  <div class="lettered-item" style="margin-left:0;">transport team can exercise its discretion when incurring meal expenses; however, Client and Interactive agree that, absent unusual circumstances.</div>
  <div class="lettered-item"><strong>C.</strong> Client is also responsible for all other miscellaneous out-of-pocket expenses incurred on behalf of, including but not limited to telephone toll calls outside the United States of America, any highway tolls, airfare, vehicle rental, and other such expenses related to the transportation of Youth.</div>
  <div class="lettered-item"><strong>D.</strong> In those cases where Client terminates the transportation of Youth after Interactive has taken custody of Youth for whatever reason, even if the facility cancels the reservation, Client is still liable to Interactive for all expenses and fees incurred by Interactive. In such cases, Interactive may in its sole discretion, reduce the fee for services provided up to the cancellation.</div>
  <div class="lettered-item"><strong>E.</strong> Client shall pay prior to the team departing. Payment must be paid by cash, certified check, money order, Paypal, or credit card before any work is commenced and said retainer is in consideration of Client&rsquo;s desire to initiate the transportation. It is agreed that if said transportation is canceled, hourly fees and expenses earned and/or incurred by Interactive as outlined above, shall be deducted from the retainer and the balance returned to Client within thirty days.</div>
  <div class="lettered-item"><strong>F.</strong> Refund Policy. In the event that the client cancels the transport services our policy is as follows. If the Client cancels within 12 hours of the scheduled transport date, Interactive Health, LLC will refund 25% of the transport fee, excluding any costs incurred prior to the cancellation. If the Client cancels with more than 12 hours but less than 24 hours notice, Interactive Health, LLC will refund 90% of the transport fee, excluding any costs already incurred.</div>
  <div class="numbered-paragraph"><strong>5.</strong> Client understands that even after exercising its best efforts, there are occasions when Youth may evade the custody of Interactive and its transportation team. In such situations, Interactive shall notify Client within <span class="fill-line" style="min-width:30px;">30</span> minutes of Youth escaping its custody and has Client&rsquo;s permission to contact any local law enforcement agencies for assistance with the situation. Further, Client agrees and consents that Interactive may employ the use of audio and video surveillance to protect themselves on from a legal standpoint; the footage will not be public record.</div>
  <div class="numbered-paragraph"><strong>6.</strong> Interactive may terminate this Agreement and its transportation services to Client and Youth if Client is in breach of any of its obligations under this Agreement or if Interactive is required to</div>
  <div class="page-number">4</div>
</div>

<!-- PAGE 5: Contract continued -->
<div class="page">
  <div class="paragraph" style="margin-left:0;">withdraw from said services to Client in accordance with the rules of professional conduct applicable to the transport agents used by Interactive. Further, Interactive may terminate this Agreement should it become aware of a situation wherein the transport agents or Youth are or will face physical or psychological harm should the transportation continue. In such cases, Interactive will immediately notify Client of the termination and inform Client where Youth may be picked-up, even if that means transferring custody of Youth to local law enforcement. Client may terminate this Agreement at any time subject to Client&rsquo;s obligation to pay Interactive as set forth above. Further, should Client terminate this Agreement during the transport of Youth, Client hereby agrees that Interactive may transfer custody of Youth to the nearest local law enforcement office or may wait for Client to come to the Youth&rsquo;s location to re-take custody of Youth. However, if Client takes longer than twenty-four hours to re-take custody of Youth, Interactive is authorized to exercise its sole discretion as to where to leave Youth, as well as to receive from Client an additional pay for the twenty-four-hour delay, plus expenses. In those cases where Interactive determines that it is in the Youth&rsquo;s best interest to wait for Client to arrive and re-take custody of Youth, Client shall pay Interactive a fee per twenty-four-hour period or part thereof, plus expenses.</div>
  <div class="numbered-paragraph"><strong>7.</strong> If it becomes necessary for Interactive to take any legal action to collect monies due or for any other matter under this contract, Client agrees to pay all costs of collection including, but not limited to, collection agency fees, certified letters, long-distance telephone calls, court costs, and reasonable attorney&rsquo;s fees. Client fully understands and agrees that in the event it becomes necessary to refer Client&rsquo;s account to a third-party agency as mentioned above, Client expressly grants Interactive the right to utilize work product and data gleaned from Client in order to defend Interactive&rsquo;s right to be paid for services rendered as is necessary.</div>
  <div class="numbered-paragraph"><strong>8.</strong> Client will hold Interactive harmless from damages, losses, costs, and expenses, including any attorney&rsquo;s fees or legal fees, suffered or incurred in connection with or arising out of claims based on the transportation of Youth, including any costs or attorney&rsquo;s fees to defend Interactive, its employees, or agents from any allegations made by Youth against them during the transportation process. In the event that Interactive becomes a party to a civil litigation due to the acts or actions of the Client, Client agrees to provide Interactive with legal representation of its choosing as well as pay any and all fines, fees, and expenses that may be incurred due to the acts or actions on the part of Client.</div>
  <div class="numbered-paragraph"><strong>9.</strong> Except as specifically provided above, Interactive disclaims all other warranties expressed or implied. This instrument contains the entire contract between both parties. Any other expressions of agreement, which are not outlined in this contract, are null and void. Any amendments or modifications of this agreement shall be in writing, duly executed by both parties, and appended to this document.</div>
  <div class="numbered-paragraph"><strong>10.</strong> This Agreement shall be interpreted according to the laws of the State of Texas.</div>
  <div class="numbered-paragraph"><strong>11.</strong> Each party irrevocably consents to exclusive jurisdiction and venue in the state and federal courts located in Williamson County, Texas.</div>
  <div class="page-number">5</div>
</div>

<!-- PAGE 6: Contract final terms -->
<div class="page">
  <div class="numbered-paragraph"><strong>12.</strong> Any action relating to this Agreement, or to the services provided under this Agreement, whether sounding in contract or tort shall be brought within a court of competent jurisdiction in Williamson County, Texas.</div>
  <div class="paragraph" style="margin-top:30px;">---</div>
  <div class="paragraph" style="text-align:center;margin-top:40px;">(SEE NEXT PAGE FOR SIGNATURES)</div>
  <div class="page-number">6</div>
</div>

<!-- PAGE 7: Signature Page -->
<div class="page">
  <div class="header"><div class="form-title">SIGNATURE PAGE</div></div>
  <div class="paragraph">I, <span class="fill-line">${clientPrintedName}</span> (CLIENT) have read, understand and agree to the terms and conditions as set forth in this contract and hereby agree to retain Interactive Health, LLC.</div>
  <div class="paragraph">Signed this <span class="fill-line" style="min-width:50px;">${todayDay}</span> day of <span class="fill-line" style="min-width:100px;">${todayMonth}</span>, <span class="fill-line" style="min-width:50px;">${todayYear}</span> by:</div>
  <div style="margin-top:30px;">
    <div style="margin-bottom:30px;">
      ${renderSignatureSVG(form.contract_signature)}<br>
      <span class="signature-label">CLIENT&rsquo;s Signature</span>
      <div class="timestamp-note">Electronically signed: ${contractSignedTimestamp}</div>
    </div>
    <div style="margin-bottom:30px;">
      <span class="fill-line" style="min-width:250px;">${clientPrintedName}</span><br>
      <span class="signature-label">Print name</span>
    </div>
    <div style="margin-bottom:30px;">
      ${renderSignatureSVG(form.agency_signature)}<br>
      <span class="signature-label">Interactive Health, LLC</span>
      ${form.agency_signed_at ? `<div class="timestamp-note">Electronically signed: ${formatTimestamp(form.agency_signed_at)}</div>` : ''}
    </div>
    <div>
      <span class="fill-line" style="min-width:250px;">${escapeHtml(form.agency_printed_name || '')}</span><br>
      <span class="signature-label">Print name</span>
    </div>
  </div>
  <div class="completion-box">
    <strong>DOCUMENT ELECTRONICALLY COMPLETED</strong><br>
    ${completionTimestamp}<br><br>
    <span style="font-size:10pt;">
      Document delivered to:<br>
      ${emailsList.map(escapeHtml).join('<br>')}
    </span>
  </div>
  <div class="page-number">7</div>
</div>

</body>
</html>`;
}

// ---------------------------------------------------------------------------
// PDF generation & sharing
// ---------------------------------------------------------------------------

export async function generatePDF(form: ParentForm): Promise<string | null> {
  try {
    const html = generateFormHTML(form);
    const result = await Print.printToFileAsync({
      html,
      width: 612,  // 8.5 inches
      height: 792, // 11 inches
    });
    return result?.uri ?? null;
  } catch (error) {
    console.error('[PDF] Generation failed:', error);
    return null;
  }
}

export async function sharePDF(pdfUri: string): Promise<void> {
  const isAvailable = await Sharing.isAvailableAsync();
  if (isAvailable) {
    await Sharing.shareAsync(pdfUri, {
      mimeType: 'application/pdf',
      dialogTitle: 'Share IYT Parent Form',
      UTI: 'com.adobe.pdf',
    });
  }
}

export async function emailPDF(
  pdfUri: string,
  recipients: string[],
  youthName: string,
  guardianName: string,
): Promise<boolean> {
  const isAvailable = await MailComposer.isAvailableAsync();
  if (!isAvailable) {
    // Fall back to sharing
    await sharePDF(pdfUri);
    return false;
  }

  await MailComposer.composeAsync({
    recipients,
    subject: `IYT Contract - ${youthName}`,
    body: `Please find attached the completed IYT Transport Contract for ${youthName}.\n\nGuardian: ${guardianName}\nCompleted: ${format(new Date(), "MMMM d, yyyy 'at' h:mm a")}\n\nThank you,\nInteractive Youth Transport`,
    isHtml: false,
    attachments: [pdfUri],
  });
  return true;
}
