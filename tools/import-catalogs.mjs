// Invoked by import-catalogs.py. Only public catalog files and their licenses are read.
import {readFile,writeFile} from 'node:fs/promises';
import vm from 'node:vm';
const [primaryRef,secondaryRef,licenseRef]=process.argv.slice(2);
if([primaryRef,secondaryRef,licenseRef].some(ref=>!/^[a-f0-9]{40}$/.test(ref||'')))throw Error('Three immutable commit SHAs are required');
const root=new URL('../',import.meta.url);
vm.runInThisContext(await readFile(new URL('src/web/catalogs.js',root),'utf8'));
vm.runInThisContext(await readFile(new URL('src/web/catalog-bundle.js',root),'utf8'));
const request=async(url,options={})=>{
  const response=await fetch(url,{headers:options.headers,signal:AbortSignal.timeout(60000)}),bytes=new Uint8Array(await response.arrayBuffer());
  return {status:response.status,bytes,text:new TextDecoder().decode(bytes)};
};
const snapshots=await phigrosCatalogs.update(request,phigrosCatalogBundle.snapshots,{primaryRef,secondaryRef});
if(snapshots.warnings.length)throw Error(snapshots.warnings.join('; '));
const licenses=await Promise.all([
  [`https://raw.githubusercontent.com/Catrong/phi-plugin/${primaryRef}/resources/LICENSE`,'phi-plugin-resources.LICENSE'],
  [`https://raw.githubusercontent.com/7aGiven/Phigros_Resource/${licenseRef}/LICENSE`,'Phigros_Resource.LICENSE'],
].map(async([url,name])=>{const response=await request(url);if(response.status!==200)throw Error(`License fetch failed: ${url}`);return [name,response.bytes];}));
const bundle={formatVersion:1,sources:['Catrong/phi-plugin','7aGiven/Phigros_Resource'],snapshots};
await writeFile(new URL('src/web/catalog-bundle.js',root),'globalThis.phigrosCatalogBundle = '+JSON.stringify(bundle)+';\n');
for(const [name,bytes] of licenses)await writeFile(new URL('third_party/'+name,root),bytes);
console.log(`Imported ${snapshots.length} catalogs; latest ${snapshots.at(-1).label} (${snapshots.at(-1).code})`);
