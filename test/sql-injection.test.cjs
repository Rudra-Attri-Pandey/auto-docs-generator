'use strict';
/*
 * DocuForge AI — SQLite Tests (no Firebase mode)
 * Covers: two-account data isolation, SQL injection prevention,
 * storage persistence, API error handling (non-Firebase).
 * DocuForge db.js hardcodes auto_docs.db (no DATABASE_PATH env support),
 * so we delete the file before each database test.
 */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const fs=require('node:fs');
const path=require('node:path');

async function withEnv(vars, fn) {
  const saved = {};
  for (const k of Object.keys(vars)) saved[k] = process.env[k];
  for (const [k, v] of Object.entries(vars)) process.env[k] = v;
  for (const m of ['../firebase-auth','../db','../supabase']) {
    const rp = require.resolve(m);
    if (require.cache[rp]) delete require.cache[rp];
  }
  try { return await fn(); } finally {
    for (const k of Object.keys(vars)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    for (const m of ['../firebase-auth','../db','../supabase']) {
      const rp = require.resolve(m);
      if (require.cache[rp]) delete require.cache[rp];
    }
  }
}

const DB_FILE = path.join(__dirname, '..', 'auto_docs.db');
function cleanupDb() {
  try { fs.unlinkSync(DB_FILE); } catch (_) {}
}

// ============================================================
// Two-account data isolation (SQLite)
// ============================================================

test('two-account data isolation via db.js owner_id scoping',async()=>{
  cleanupDb();
  try {
    const db=require('../db');
    assert.equal(db.storeMode(),'sqlite');

    const docAId = await db.insertDocHistory({title:'Doc A',format:'readme',raw_code:'code A',generated_doc:'doc A'},'uid-alice');
    assert.ok(docAId);
    assert.equal(typeof docAId.id, 'number', 'insertDocHistory must return numeric id');

    const docBId = await db.insertDocHistory({title:'Doc B',format:'readme',raw_code:'code B',generated_doc:'doc B'},'uid-bob');
    assert.ok(docBId);
    assert.equal(typeof docBId.id, 'number', 'insertDocHistory must return numeric id');

    const docsA = await db.listDocHistory(20,'uid-alice');
    assert.equal(docsA.length,1);
    assert.equal(docsA[0].title,'Doc A');

    const docsB = await db.listDocHistory(20,'uid-bob');
    assert.equal(docsB.length,1);
    assert.equal(docsB[0].title,'Doc B');

    await db.deleteDocHistory(docBId.id,'uid-alice');
    const docsBAfter = await db.listDocHistory(20,'uid-bob');
    assert.equal(docsBAfter.length,1,'Doc B should not be deleted by Account A');

    await db.deleteDocHistory(docAId.id,'uid-alice');
    const docsAAfter = await db.listDocHistory(20,'uid-alice');
    assert.equal(docsAAfter.length,0,'Doc A should be deleted by Account A');
  } finally {
    cleanupDb();
  }
});

// ============================================================
// SQL injection prevention (SQLite)
// ============================================================

test('SQL injection prevention: ownerId cannot leak cross-account docs',async()=>{
  cleanupDb();
  try {
    const db=require('../db');
    assert.equal(db.storeMode(),'sqlite');

    await db.insertDocHistory({title:'Doc A',format:'readme',raw_code:'code A',generated_doc:'doc A'},'uid-alice');
    await db.insertDocHistory({title:'Doc B',format:'readme',raw_code:'code B',generated_doc:'doc B'},'uid-bob');

    const docs = await db.listDocHistory(20,"' OR '1'='1");
    assert.equal(docs.length,0,'SQL injection via ownerId should return 0 docs');

    const docs2 = await db.listDocHistory(20,"' OR 1=1 --");
    assert.equal(docs2.length,0,'SQL injection via ownerId (variant 2) should return 0 docs');

    const allAlice = await db.listDocHistory(20,'uid-alice');
    assert.ok(allAlice.length >= 1,'Alice data should still be intact');
    const allBob = await db.listDocHistory(20,'uid-bob');
    assert.ok(allBob.length >= 1,'Bob data should still be intact');
  } finally {
    cleanupDb();
  }
});

test('SQL injection prevention: getDocVectors ownerId filter is parameterized',async()=>{
  cleanupDb();
  try {
    const db=require('../db');
    await db.saveDocVectors([
      {doc_id:'vec-a',title:'Vec A',format:'RAW_CODE',chunk_text:'chunk a',vector:[1,2,3]}
    ],'uid-alice');

    const vecs = await db.getDocVectors("uid-alice' OR '1'='1");
    assert.equal(vecs.length,0,'SQL injection in getDocVectors ownerId should return 0 vectors');

    const valid = await db.getDocVectors('uid-alice');
    assert.ok(valid.length >= 1,'Valid ownerId should return vectors');
  } finally {
    cleanupDb();
  }
});

test('SQL injection prevention: clearDocVectors ownerId filter is parameterized',async()=>{
  cleanupDb();
  try {
    const db=require('../db');
    await db.saveDocVectors([
      {doc_id:'vec-x',title:'Vec X',format:'RAW_CODE',chunk_text:'chunk x',vector:[1,2,3]}
    ],'uid-x');

    await db.clearDocVectors("uid-x' OR '1'='1");
    const remaining = await db.getDocVectors('uid-x');
    assert.equal(remaining.length,1,'SQL injection should not clear vectors');
  } finally {
    cleanupDb();
  }
});

test('SQL injection prevention: deleteDocHistory ownerId filter is parameterized',async()=>{
  cleanupDb();
  try {
    const db=require('../db');
    await db.insertDocHistory({title:'Doc Y',format:'readme',raw_code:'code Y',generated_doc:'doc Y'},'uid-y');
    const docs = await db.listDocHistory(20,'uid-y');
    assert.ok(docs.length >= 1);

    await db.deleteDocHistory(docs[0].id,"uid-y' OR '1'='1");
    const remaining = await db.listDocHistory(20,'uid-y');
    assert.equal(remaining.length,1,'SQL injection should not delete doc');
  } finally {
    cleanupDb();
  }
});

// ============================================================
// Storage persistence (SQLite)
// ============================================================

test('storage persistence: docs survive require.cache clear and reload',async()=>{
  cleanupDb();
  try {
    const db1 = require('../db');
    assert.equal(db1.storeMode(),'sqlite');
    await db1.insertDocHistory({title:'Persistent Doc',format:'readme',raw_code:'code',generated_doc:'doc'},'uid-persist');
    const before = await db1.listDocHistory(20,'uid-persist');
    assert.equal(before.length, 1);

    delete require.cache[require.resolve('../db')];
    const db2 = require('../db');
    await new Promise(r=>setTimeout(r,100));

    const after = await db2.listDocHistory(20,'uid-persist');
    assert.equal(after.length, 1, 'Doc should persist across module reload');
    assert.equal(after[0].title, 'Persistent Doc');
    assert.equal(after[0].owner_id, 'uid-persist');
  } finally {
    cleanupDb();
  }
});

test('storage persistence: RAG vectors survive module reload',async()=>{
  cleanupDb();
  try {
    const db1 = require('../db');
    await db1.saveDocVectors([
      {doc_id:'vec-1',title:'Vector 1',format:'RAW_CODE',chunk_text:'chunk 1',vector:[0.1,0.2,0.3]}
    ],'uid-vec');
    const vecsBefore = await db1.getDocVectors('uid-vec');
    assert.equal(vecsBefore.length,1);

    delete require.cache[require.resolve('../db')];
    const db2 = require('../db');
    await new Promise(r=>setTimeout(r,100));

    const vecsAfter = await db2.getDocVectors('uid-vec');
    assert.equal(vecsAfter.length,1,'Vectors should persist across module reload');
  } finally {
    cleanupDb();
  }
});

test('storage persistence: owner-scoped isolation survives reload',async()=>{
  cleanupDb();
  try {
    const db1 = require('../db');
    await db1.insertDocHistory({title:'Doc A',format:'readme',raw_code:'code A',generated_doc:'doc A'},'owner-a');
    await db1.insertDocHistory({title:'Doc B',format:'readme',raw_code:'code B',generated_doc:'doc B'},'owner-b');

    delete require.cache[require.resolve('../db')];
    const db2 = require('../db');
    await new Promise(r=>setTimeout(r,100));

    const docsA = await db2.listDocHistory(20,'owner-a');
    assert.equal(docsA.length,1);
    assert.equal(docsA[0].title,'Doc A');

    const docsB = await db2.listDocHistory(20,'owner-b');
    assert.equal(docsB.length,1);
    assert.equal(docsB[0].title,'Doc B');

    await db2.deleteDocHistory(docsB[0].id,'owner-a');
    const docsBAfter = await db2.listDocHistory(20,'owner-b');
    assert.equal(docsBAfter.length,1,'Cross-account delete blocked after reload');
  } finally {
    cleanupDb();
  }
});

// ============================================================
// API error handling (non-Firebase)
// ============================================================

test('API error handling: nonexistent route returns 404',async()=>{
  await withEnv({}, async()=>{
    const app=express();app.use(express.json());
    const auth=require('../firebase-auth');
    auth.install(app,{requireAccount:()=>false,storageReady:()=>true});
    const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
    const base='http://127.0.0.1:'+server.address().port;
    try{
      const res=await fetch(base+'/api/nonexistent');
      assert.equal(res.status,404);
    }finally{await new Promise(r=>server.close(r));}
  });
});