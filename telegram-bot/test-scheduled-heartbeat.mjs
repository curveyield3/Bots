import assert from 'node:assert/strict';
import worker from './src/index.js';
import {heartbeatCron,runScheduledHeartbeat} from './src/scheduled-heartbeat.js';
const records=[],capture=log=>records.push(JSON.parse(log));
const when=Date.parse('2026-12-05T04:40:00Z');
assert.equal(runScheduledHeartbeat({cron:'* * * * *',scheduledTime:when},capture),false);
assert.equal(runScheduledHeartbeat({cron:heartbeatCron,scheduledTime:Infinity},capture),false);
assert.equal(records.length,0);
const previous=console.info;
try{console.info=capture;await worker.scheduled({cron:heartbeatCron,scheduledTime:when},{},{});}finally{console.info=previous;}
assert.deepEqual(records,[{event:'curveyield_monitor_heartbeat',scheduledUtc:'2026-12-05T04:40:00.000Z',cron:heartbeatCron}]);
console.log('Phase 5 heartbeat: production scheduler entry point and exact UTC marker passed locally');
