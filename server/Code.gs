/**
 * MB당스클럽 공용 저장소 (Google Apps Script 웹앱)
 * - 데이터: 구글 시트 'MB당스클럽 데이터' 의 store 시트에 한 줄씩 저장 (col, id, json, updated)
 * - 파일(사진·회칙 문서): 구글 드라이브 'MB당스클럽 파일' 폴더
 * 배포: 배포 > 새 배포 > 웹 앱 / 실행: 나 / 액세스: 모든 사용자
 */
var SHEET = 'store';

function props_() { return PropertiesService.getScriptProperties(); }

/** 모든 파일을 담는 'MB당스클럽' 폴더 (내 드라이브) */
function root_() {
  var id = props_().getProperty('ROOT');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var f = DriveApp.createFolder('MB당스클럽');
  props_().setProperty('ROOT', f.getId());
  return f;
}
/** 모임 비밀번호: 정해져 있으면 저장·업로드·삭제할 때 맞아야 함 (보기는 누구나) */
function hasPin_() { return !!props_().getProperty('PIN'); }
function pinOk_(p) { var s = props_().getProperty('PIN'); return !s || String(p || '') === s; }

function ss_() {
  var id = props_().getProperty('SSID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) {} }
  var ss = SpreadsheetApp.create('MB당스클럽 데이터');
  props_().setProperty('SSID', ss.getId());
  try { DriveApp.getFileById(ss.getId()).moveTo(root_()); } catch (e) {}
  var sh = ss.getSheets()[0];
  sh.setName(SHEET);
  sh.getRange(1, 1, 1, 4).setValues([['col', 'id', 'json', 'updated']]);
  sh.setFrozenRows(1);
  return ss;
}
function sheet_() { return ss_().getSheetByName(SHEET); }

function folder_() {
  var id = props_().getProperty('FOLDER');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var f = root_().createFolder('MB당스클럽 파일');
  props_().setProperty('FOLDER', f.getId());
  return f;
}

function rev_() { return Number(props_().getProperty('REV') || 0); }
function bump_() { var r = rev_() + 1; props_().setProperty('REV', String(r)); return r; }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** 처음 한 번 실행: 시트와 폴더를 만들고 권한을 받습니다. */
function setup() {
  var root = root_();
  var ss = ss_(), fo = folder_();
  // 예전에 내 드라이브 맨 위에 만들어진 것도 'MB당스클럽' 폴더로 옮김
  try { DriveApp.getFileById(ss.getId()).moveTo(root); } catch (e) {}
  try { if (fo.getParents().next().getId() !== root.getId()) fo.moveTo(root); } catch (e) {}
  Logger.log('계정: ' + Session.getEffectiveUser().getEmail());
  Logger.log('폴더: ' + root.getUrl());
  Logger.log('시트: ' + ss.getUrl());
  Logger.log('비밀번호 설정됨: ' + hasPin_());
  return 'ok';
}

function doGet(e) {
  var a = (e && e.parameter && e.parameter.action) || 'all';
  try {
    if (a === 'rev') return out_({ ok: true, rev: rev_(), hasPin: hasPin_(), cas: 1 });
    if (a === 'file') {
      var f = DriveApp.getFileById(e.parameter.id);
      var b = f.getBlob();
      return out_({ ok: true, type: b.getContentType(), name: f.getName(), b64: Utilities.base64Encode(b.getBytes()) });
    }
    var rev = rev_();  // 내용보다 먼저 읽어야 그사이 바뀐 것을 놓치지 않음
    var vals = sheet_().getDataRange().getValues();
    var data = {};
    for (var i = 1; i < vals.length; i++) {
      var col = vals[i][0], id = vals[i][1], json = vals[i][2];
      if (!col || !json) continue;
      if (!data[col]) data[col] = {};
      try { data[col][id] = JSON.parse(json); } catch (x) {}
    }
    return out_({ ok: true, rev: rev, hasPin: hasPin_(), cas: 1, data: data });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var req = JSON.parse(e.postData.contents);
    if (req.action === 'checkpin') return out_({ ok: true, valid: pinOk_(req.pin), hasPin: hasPin_() });
    if (!pinOk_(req.pin)) return out_({ ok: false, error: 'pin' });
    if (req.action === 'setpin') {
      var np = String(req.newPin || '');
      if (!/^[0-9]{4,8}$/.test(np)) return out_({ ok: false, error: '숫자 4~8자리로 정해 주세요' });
      props_().setProperty('PIN', np);
      return out_({ ok: true });
    }
    if (req.action === 'upload') {
      var blob = Utilities.newBlob(Utilities.base64Decode(req.b64), req.type || 'application/octet-stream', req.name || 'file');
      var f = folder_().createFile(blob);
      return out_({ ok: true, id: f.getId() });
    }
    if (req.action === 'delfile') {
      try { DriveApp.getFileById(req.id).setTrashed(true); } catch (x) {}
      return out_({ ok: true });
    }
    if (req.action === 'batch') {
      // 보낸 휴대폰이 본 것보다 새 기록이 있으면 덮어쓰지 않고 돌려보냄 (앱이 합쳐서 다시 보냄)
      if (req.base != null && Number(req.base) !== rev_()) return out_({ ok: false, error: 'conflict', cas: 1 });
      var sh = sheet_();
      var vals = sh.getDataRange().getValues();
      var idx = {};
      for (var i = 1; i < vals.length; i++) idx[vals[i][0] + '\u0001' + vals[i][1]] = i + 1;
      var now = new Date();
      var dels = [];
      (req.ops || []).forEach(function (op) {
        var k = op.col + '\u0001' + op.id;
        if (op.del) { if (idx[k]) { dels.push(idx[k]); delete idx[k]; } return; }
        var json = JSON.stringify(op.data);
        if (json.length > 49000) throw new Error('너무 큰 데이터: ' + op.col + '/' + op.id);
        if (idx[k]) sh.getRange(idx[k], 3, 1, 2).setValues([[json, now]]);
        else { sh.appendRow([op.col, op.id, json, now]); idx[k] = sh.getLastRow(); }
      });
      dels.sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
      return out_({ ok: true, rev: bump_() });
    }
    return out_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
