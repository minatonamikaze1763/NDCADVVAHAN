const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../upload/upload.js'),'utf8');
test('limited customer document tools exclude bulk, printing and sharing while ERP and legacy remain unchanged',()=>{
 const ctx={};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('  function customerDocumentTools('),source.indexOf('  function applyEmployeeUiPermissions(')),ctx);
 for(const user of [{workspace:{limited:true}},{workspace:{erp:true}},{workspace:{legacy:true}}])for(const key of ['bulk','print','shareZip'])assert.equal(ctx.customerDocumentTools(user)[key],!user.workspace.limited);
});
test('render guards omit requested controls but retain Download ZIP',()=>{
 assert.match(source,/if\(customerDocumentTools\(apkProfile\)\.bulk\)host.append\(bulk\)/);
 assert.match(source,/if\(customerDocumentTools\(apkProfile\)\.print\)window.NDCVehicleReports\?\.mountCustomer/);
 assert.match(source,/if\(customerDocumentTools\(apkProfile\)\.shareZip\)toolbar.append\(shareZip\);toolbar.append\(zip,zipStatus\)/);
});
