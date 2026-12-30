/** CSV exported only on an explicit browser action; never persisted by the application. */
export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r\n]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
export function credentialsCsv(rows) {
  return '\uFEFF' + [['学号', '姓名', '初始密码'], ...rows.map(row => [row.studentNo, row.displayName, row.initialPassword])]
    .map(row => row.map(csvCell).join(',')).join('\r\n');
}
export function validateRosterFile(name, size) {
  if (!/\.(csv|xlsx)$/i.test(name)) return '仅支持CSV或XLSX名单';
  if (size <= 0 || size > 5 * 1024 * 1024) return '文件必须非空且不超过5MB';
  return null;
}
