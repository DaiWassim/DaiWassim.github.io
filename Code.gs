/**
 * Google Apps Script: saves website enquiries into a Google Sheet
 * and emails you a notification.
 *
 * Setup is in README.md (section "Connect enquiries to Google Sheets").
 */

// 1. Paste the ID of your Google Sheet here (the long text in its URL between /d/ and /edit).
var SHEET_ID = "PASTE_YOUR_SHEET_ID_HERE";
// 2. The tab name inside the sheet.
var TAB_NAME = "Enquiries";
// 3. Where to send the notification email. Leave "" to switch it off.
var NOTIFY_EMAIL = "hello@example.com";

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);

    var sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB_NAME);
    if (!sheet) {
      sheet = SpreadsheetApp.openById(SHEET_ID).insertSheet(TAB_NAME);
    }
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(["Date", "Name", "Email", "Phone", "Quote", "Message", "Page", "Status"]);
      sheet.setFrozenRows(1);
    }

    sheet.appendRow([
      new Date(),
      clean(data.name),
      clean(data.email),
      clean(data.phone),
      clean(data.quote),
      clean(data.message),
      clean(data.page),
      "New"
    ]);

    if (NOTIFY_EMAIL) {
      MailApp.sendEmail({
        to: NOTIFY_EMAIL,
        replyTo: clean(data.email),
        subject: "New website enquiry from " + clean(data.name),
        body: "Name: " + clean(data.name) + "\n" +
              "Email: " + clean(data.email) + "\n" +
              "Phone: " + clean(data.phone) + "\n" +
              "Quote: " + clean(data.quote) + "\n\n" +
              clean(data.message)
      });
    }
    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

// Keeps text short and stops spreadsheet formulas ("=...", "+...") from running.
function clean(v) {
  var s = String(v == null ? "" : v).slice(0, 2000);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}
