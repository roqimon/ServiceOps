/**
 * Google Apps Script Web App untuk menerima hasil submit tiket dari ServiceOps
 * dan mengisi kolom NO. TICKET (serta NO. WORK ORDER jika ada) secara otomatis.
 *
 * Cara pasang di Google Sheets:
 * 1. Buka Google Sheets -> Extensions -> Apps Script
 * 2. Tempel seluruh kode ini ke Code.gs lalu Save
 * 3. Klik Deploy -> New deployment -> Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4. Salin Web App URL (https://script.google.com/macros/s/.../exec) ke Pengaturan Auto Tiket di ServiceOps
 */

var SHARED_SECRET = ''; // Opsional: samakan dengan Secret Token di Pengaturan ServiceOps jika ingin dipakai

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (SHARED_SECRET && String(payload.secret || '') !== SHARED_SECRET) {
      return jsonResponse({ ok: false, error: 'Secret token tidak cocok.' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss && payload.spreadsheetId) {
      ss = SpreadsheetApp.openById(String(payload.spreadsheetId));
    }
    if (!ss) {
      return jsonResponse({ ok: false, error: 'Spreadsheet tidak ditemukan (kirim spreadsheetId atau pasang script dari Extensions > Apps Script).' });
    }
    var targetGid = String(payload.sheetGid || '').trim();
    var sheet = findSheetByGid(ss, targetGid) || ss.getActiveSheet();

    if (payload.action === 'ping') {
      return jsonResponse({
        ok: true,
        spreadsheetName: ss.getName(),
        sheetName: sheet.getName(),
        sheetId: String(sheet.getSheetId()),
        lastRow: sheet.getLastRow(),
      });
    }

    if (payload.action === 'writeTicket') {
      return handleWriteTicket(sheet, payload);
    }

    return jsonResponse({ ok: false, error: 'Action tidak dikenal: ' + String(payload.action || '') });
  } catch (err) {
    return jsonResponse({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function findSheetByGid(ss, gid) {
  if (!gid) return null;
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (String(sheets[i].getSheetId()) === gid) return sheets[i];
  }
  return null;
}

function norm(val) {
  return String(val == null ? '' : val).trim().toUpperCase().replace(/\s+/g, ' ');
}

function formatCellDate(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'dd/MM/yyyy');
  }
  return String(val == null ? '' : val).trim();
}

function findHeaderIndexes(headerRow) {
  var map = {};
  for (var i = 0; i < headerRow.length; i++) {
    var key = norm(headerRow[i]);
    if (key && map[key] === undefined) map[key] = i;
  }
  return {
    tanggal: map['TANGGAL'] !== undefined ? map['TANGGAL'] : 1,
    codeUnit: map['CODE UNIT'] !== undefined ? map['CODE UNIT'] : 4,
    materialGroup: map['MATERIAL GROUP'] !== undefined ? map['MATERIAL GROUP'] : 6,
    ticket: map['NO. TICKET'] !== undefined ? map['NO. TICKET'] : 12,
    wo: map['NO. WORK ORDER'] !== undefined ? map['NO. WORK ORDER'] : 13,
  };
}

function handleWriteTicket(sheet, payload) {
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), 14);
  if (lastRow < 2) return jsonResponse({ ok: false, error: 'Sheet kosong' });

  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var idx = findHeaderIndexes(headers);

  var targetDate = String(payload.tanggal || '').trim();
  var targetCode = norm(payload.codeUnit);
  var targetMat = norm(payload.materialGroup);
  var hintRow = Number(payload.sheetRowNo || 0);

  var matchedRow = 0;

  // 1. Cek cepat pada nomor baris yang tercatat
  if (hintRow >= 2 && hintRow <= lastRow) {
    var rowVals = sheet.getRange(hintRow, 1, 1, lastCol).getValues()[0];
    if (
      formatCellDate(rowVals[idx.tanggal]) === targetDate &&
      norm(rowVals[idx.codeUnit]) === targetCode &&
      (!targetMat || norm(rowVals[idx.materialGroup]) === targetMat)
    ) {
      matchedRow = hintRow;
    }
  }

  // 2. Fallback scan jika posisi baris di sheet bergeser
  if (!matchedRow) {
    var allVals = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
    for (var r = allVals.length - 1; r >= 0; r--) {
      var rv = allVals[r];
      if (
        formatCellDate(rv[idx.tanggal]) === targetDate &&
        norm(rv[idx.codeUnit]) === targetCode &&
        (!targetMat || norm(rv[idx.materialGroup]) === targetMat)
      ) {
        matchedRow = r + 2;
        break;
      }
    }
  }

  if (!matchedRow) {
    return jsonResponse({
      ok: false,
      error: 'Baris tidak ditemukan di sheet untuk ' + targetDate + ' / ' + targetCode,
    });
  }

  var updatedFields = [];
  var ticketNo = String(payload.ticketNumber || '').trim();
  var woNo = String(payload.woNumber || '').trim();
  var overwrite = Boolean(payload.overwrite);

  if (ticketNo) {
    var tCell = sheet.getRange(matchedRow, idx.ticket + 1);
    var curTicket = String(tCell.getDisplayValue() || '').trim();
    if (!curTicket || overwrite) {
      tCell.setNumberFormat('@').setValue(ticketNo);
      updatedFields.push('NO. TICKET');
    }
  }

  if (woNo) {
    var wCell = sheet.getRange(matchedRow, idx.wo + 1);
    var curWo = String(wCell.getDisplayValue() || '').trim();
    if (!curWo || overwrite) {
      wCell.setNumberFormat('@').setValue(woNo);
      updatedFields.push('NO. WORK ORDER');
    }
  }

  return jsonResponse({
    ok: true,
    matchedRow: matchedRow,
    updatedFields: updatedFields,
    ticketNumber: ticketNo,
    woNumber: woNo,
  });
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
