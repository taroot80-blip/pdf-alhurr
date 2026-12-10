// تضمين الأيقونة ومعلومات الإصدار في ملف exe دون wine (resedit)
const fs = require('fs');
const path = require('path');
exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit');
  const exe = path.join(ctx.appOutDir, ctx.packager.appInfo.productFilename + '.exe');
  const exePath = fs.existsSync(exe) ? exe : path.join(ctx.appOutDir, 'PDF-Alhurr.exe');
  const data = fs.readFileSync(exePath);
  const pe = ResEdit.NtExecutable.from(data, { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(pe);
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'build', 'icon.ico')));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const lang = groups.length ? groups[0].lang : 1033;
  const id = groups.length ? groups[0].id : 1;
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, id, lang, ico.icons.map(i => i.data));
  const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const v = ctx.packager.appInfo.version.split('.').map(Number);
  for (const vi of vis) {
    vi.setFileVersion(v[0], v[1], v[2], 0); vi.setProductVersion(v[0], v[1], v[2], 0);
    for (const l of vi.getAllLanguagesForStringValues()) {
      vi.setStringValues(l, { FileDescription: 'PDF الحر', ProductName: 'PDF الحر', CompanyName: 'محمد علي المعاتيق',
        OriginalFilename: 'PDF-Alhurr.exe', InternalName: 'PDF-Alhurr', LegalCopyright: '© محمد علي المعاتيق' });
    }
    vi.outputToResourceEntries(res.entries);
  }
  res.outputResource(pe);
  fs.writeFileSync(exePath, Buffer.from(pe.generate()));
  console.log('  • resedit: icon + version embedded →', path.basename(exePath));
};
