import assert from 'node:assert/strict';
import manifest from './.wrangler/knowledge-refresh/release.json' with {type:'json'};
import {isActiveReleaseMatch} from './src/release-source-proof.js';
const item=manifest.batches[0][0], valid={id:item.id,metadata:{...item.metadata,text:item.text}};
assert.equal(isActiveReleaseMatch(valid,manifest.generation),true);
for(const altered of [
 {...valid,id:'unknown'},
 {...valid,metadata:{...valid.metadata,text:item.text+' Additional unsupported claim.'}},
 {...valid,metadata:{...valid.metadata,sourceId:'docs:omni-vaults'}},
 {...valid,metadata:{...valid.metadata,url:'https://example.com/'}},
 {...valid,metadata:{...valid.metadata,generation:'docs-aaaaaaaaaaaaaaaaaaaa'}},
])assert.equal(isActiveReleaseMatch(altered,manifest.generation),false);
console.log('Active documentation proof rejects excerpts not matching the shipped release exactly');
