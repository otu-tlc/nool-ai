// ============================================================
// Ontario Tech University | Student Learning Support (SLS)
// Teaching and Learning Centre · Coding and Programming
// ------------------------------------------------------------
// File:        push-hours.gs
// Topic:       Ask Hunter: send Study Hall hours to the Worker
// Description: Add this file to the Apps Script project of the
//              "Data Store for Drop-In Hours" sheet. Every 15 minutes it
//              sends the Regular Hours, Deviations and Meet links to
//              Ask Hunter, so Hunter can say what's open right now.
// Author:      Benjamin D. Fedoruk
// Contact:     Benjamin.Fedoruk@ontariotechu.ca
// Created:     2026-12-16
// License:     SPDX-License-Identifier: MIT  (see LICENSE)
//
// This is a learning resource, not an assignment solution.
// Do not submit it, or adapt it and submit it, as your own work.
// ============================================================
//
// Setup (once):
//   1. Extensions > Apps Script in the Data Store sheet; add this file.
//   2. Project Settings > Script Properties: add
//        ASK_HUNTER_URL    https://nool-ai.otu-tlc.workers.dev/admin/hours
//        ASK_HUNTER_TOKEN  (the same value as the Worker's HOURS_TOKEN secret)
//   3. Run askHunterSetup once and approve the permissions. It sends the hours now
//      and every 15 minutes after that.
// Nothing in the sheet is made public; only this script can send the hours.
// All names start with askHunter so they can't clash with the sheet's other scripts.

var ASK_HUNTER_SHEETS = { regular: "Regular Hours", deviations: "Deviations", ranges: "RANGES" };
var ASK_HUNTER_FIRST_ROW = { regular: 4, deviations: 4 }; // rows above these are titles and headers

function askHunterPush() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty("ASK_HUNTER_URL"), token = props.getProperty("ASK_HUNTER_TOKEN");
  if (!url || !token) throw new Error("Set ASK_HUNTER_URL and ASK_HUNTER_TOKEN in Project Settings > Script Properties.");
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  function rows(name, firstRow, width) {
    var sh = ss.getSheetByName(name);
    if (!sh) throw new Error('No sheet named "' + name + '".');
    var last = sh.getLastRow();
    if (last < firstRow) return [];
    // Display values keep dates as 12/8/2026 and times as 1400, as typed in the sheet.
    return sh.getRange(firstRow, 1, last - firstRow + 1, width).getDisplayValues()
      .filter(function (r) { return String(r[0]).trim() !== ""; });
  }

  var links = {};
  var ranges = ss.getSheetByName(ASK_HUNTER_SHEETS.ranges);
  if (ranges) {
    ranges.getDataRange().getDisplayValues().forEach(function (r) {
      for (var c = 0; c + 1 < r.length; c++) {
        if (String(r[c]).trim() && /^https?:\/\/meet\.google\.com\//i.test(String(r[c + 1]).trim())) links[String(r[c]).trim()] = String(r[c + 1]).trim();
      }
    });
  }

  var payload = {
    regular: rows(ASK_HUNTER_SHEETS.regular, ASK_HUNTER_FIRST_ROW.regular, 7),      // Subject, Day, Start, End, Location, Start Date, End Date
    deviations: rows(ASK_HUNTER_SHEETS.deviations, ASK_HUNTER_FIRST_ROW.deviations, 6), // Subject, Type, Date, Start, End, Modality before
    links: links,
  };
  var res = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + token },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  var code = res.getResponseCode();
  if (code !== 200) throw new Error("Ask Hunter refused the hours (HTTP " + code + "): " + res.getContentText().slice(0, 300));
  Logger.log("Sent to Ask Hunter: " + res.getContentText());
}

function askHunterSetup() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "askHunterPush") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("askHunterPush").timeBased().everyMinutes(15).create();
  askHunterPush();
}
