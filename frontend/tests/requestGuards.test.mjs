import test from 'node:test'
import assert from 'node:assert/strict'
import { createGuardedFetch, installRequestGuards } from '../src/requestGuards.js'

const origin='https://hanui.example.test'
const record=(etag,id=1,visitId=2)=>new Response(JSON.stringify({record:{id,visitId}}),{
  headers:{'Content-Type':'application/json',ETag:etag},
})

test('installing twice does not wrap the transport twice',()=>{
  const target={fetch:async()=>new Response('{}'),location:{origin}}
  installRequestGuards(target)
  const first=target.fetch
  installRequestGuards(target)
  assert.equal(target.fetch,first)
})

test('each tab keeps its own consulted version; writes and PAUSE transmit it',async()=>{
  const calls=[]
  let current='"v1"'
  const fetcher=async(input,init)=>{
    calls.push({input,init})
    return record(current)
  }
  const tabA=createGuardedFetch(fetcher,origin)
  const tabB=createGuardedFetch(fetcher,origin)
  await tabA('/api/consultations/1')
  current='"v2"'
  await tabB('/api/consultations/1')
  await tabA('/api/consultations/1',{method:'PATCH',body:'{}'})
  assert.equal(calls.at(-1).init.headers.get('if-match'),'"v1"')
  await tabB('/api/visits/2/status',{method:'PATCH',body:JSON.stringify({action:'PAUSE'})})
  assert.equal(calls.at(-1).init.headers.get('if-match'),'"v2"')
})

test('conflicts do not advance the saved version',async()=>{
  const calls=[]
  const fetcher=async(input,init)=>{
    calls.push(init)
    return init.method==='PATCH'?new Response('{}',{status:409}):record('"v1"')
  }
  const guarded=createGuardedFetch(fetcher,origin)
  await guarded('/api/consultations/1')
  await guarded('/api/consultations/1',{method:'PATCH'})
  await guarded('/api/consultations/1',{method:'PATCH'})
  assert.equal(calls.at(-1).headers.get('if-match'),'"v1"')
})

test('concurrent identical prescription requests share one request and independently readable responses',async()=>{
  let release
  let calls=0
  const delayed=new Promise(resolve=>{release=resolve})
  const guarded=createGuardedFetch(async(input,init)=>{
    calls++
    assert.equal(init.headers.get('idempotency-key'),'synthetic-key')
    await delayed
    return new Response(JSON.stringify({record:{rxId:1}}),{status:201})
  },origin,()=> 'synthetic-key')
  const first=guarded('/api/prescriptions',{method:'POST',body:'{"caseId":1}'})
  const second=guarded('/api/prescriptions',{method:'POST',body:'{"caseId":1}'})
  assert.equal(calls,1)
  release()
  assert.deepEqual(await (await first).json(),await (await second).json())
})

test('uncertain network outcomes and server errors retry with the original key',async()=>{
  const keys=[]
  let attempts=0
  const guarded=createGuardedFetch(async(input,init)=>{
    keys.push(init.headers.get('idempotency-key'))
    if (++attempts===1) throw new Error('network lost after write')
    return new Response('{}',{status:attempts===2?503:201})
  },origin,()=>`key-${attempts}`)
  const options={method:'POST',body:'{"caseId":1}'}
  await assert.rejects(guarded('/api/prescriptions',options))
  await guarded('/api/prescriptions',options)
  await guarded('/api/prescriptions',options)
  assert.equal(new Set(keys).size,1)
})

test('a distinct successful create intent can create another prescription',async()=>{
  const keys=[]
  let serial=0
  const guarded=createGuardedFetch(async(input,init)=>{
    keys.push(init.headers.get('idempotency-key'))
    return new Response('{}',{status:201})
  },origin,()=>`intent-${++serial}`)
  const options={method:'POST',body:'{"caseId":1}'}
  await guarded('/api/prescriptions',options)
  await guarded('/api/prescriptions',options)
  assert.notEqual(keys[0],keys[1])
})

test('different explicit request keys are separate intents even with identical bodies',async()=>{
  const keys=[]
  const guarded=createGuardedFetch(async(input,init)=>{
    keys.push(init.headers.get('idempotency-key'))
    return new Response('{}',{status:201})
  },origin)
  await Promise.all(['explicit-one','explicit-two'].map(key=>guarded('/api/prescriptions',{
    method:'POST',body:'{}',headers:{'Idempotency-Key':key},
  })))
  assert.deepEqual(keys,['explicit-one','explicit-two'])
})

test('external requests are untouched and login clears per-user versions',async()=>{
  const calls=[]
  const guarded=createGuardedFetch(async(input,init)=>{
    calls.push({input,init})
    return input==='/api/consultations/1'?record('"private"'):new Response('{}')
  },origin)
  const options={headers:{'X-Custom':'value'}}
  await guarded('https://external.example.test/api/consultations/1',options)
  assert.equal(calls.at(-1).init,options)
  await guarded('/api/consultations/1')
  await guarded('/api/auth/login',{method:'POST'})
  await guarded('/api/consultations/1',{method:'PATCH'})
  assert.equal(calls.at(-1).init.headers.has('if-match'),false)
})
