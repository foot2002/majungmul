import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Execute the production persistence boundaries with a controllable transport.
// This verifies ordering across two login epochs without relying on timer races.
function harness() {
  const source = readFileSync("src/majungmul/app.ts", "utf8");
  const persistence = source.slice(
    source.indexOf("async function saveState(){"),
    source.indexOf("async function deleteMat("),
  );
  const writes: { path: string; body: any; release: () => void }[] = [];
  const apiFetch = (path: string, init: RequestInit) =>
    new Promise((resolve) => {
      writes.push({
        path,
        body: JSON.parse(String(init.body)),
        release: () => resolve({ res: { ok: true }, data: { ok: true } }),
      });
    });
  const storage = new Map();
  const run = new Function(
    "apiFetch",
    "storage",
    `
    let S={name:'A'},M={},AUTH={user:{id:'A'}},authGen=0,cloudLoadVersion=0;
    let saving=false,pendingSave=false,savePromise=null,saveOwner=null,workspaceNumber=0;
    const workspaceNumbers=new WeakMap(),matWriting=new Map(),matPending=new Set();
    const freeMode=false,guestMode=false,exampleMode=false,USE_RDS=true;
    let cloudStateReadyAccount='A';
    const UI={v2Preview:false,view:'home'},materialsKey='materials';
    const localStorage={setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)},workspaceStorage=()=>localStorage;
    const openCloudLoadNotice=()=>{},isSeedShop=()=>false,stampAccount=()=>{},openSaveNotice=()=>{};
    ${persistence}
    return {saveState,saveMat,setUser:(id)=>{S={name:id};M={};AUTH.user={id};cloudStateReadyAccount=id;authGen++;cloudLoadVersion++;},
      photo:()=>{const m={id:'shared-photo',summary:S.name};M[m.id]=m;return m;}};
  `,
  )(apiFetch, storage);
  return { run, writes };
}
it.each(["A", "B"])(
  "flushes the new login state after the prior login finishes (%s)",
  async (next) => {
    const { run, writes } = harness();
    const first = run.saveState();
    run.setUser(next);
    const second = run.saveState();
    expect(writes).toHaveLength(1);
    writes[0]!.release();
    await first;
    await Promise.resolve();
    await Promise.resolve();
    expect(writes).toHaveLength(2);
    expect(writes[1]!.body).toEqual({ state: { name: next }, expectedUserId: next });
    writes[1]!.release();
    expect(await second).toBe(true);
  },
);
it.each(["A", "B"])("preserves latest material edits across login epochs (%s)", async (next) => {
  const { run, writes } = harness();
  const old = run.photo();
  old.summary = "old description";
  const first = run.saveMat(old);
  run.setUser(next);
  const latest = run.photo();
  latest.summary = "latest description";
  const second = run.saveMat(latest);
  if (next === "A") {
    // Same DB row: wait for the old commit, then send the new value.
    expect(writes).toHaveLength(1);
    writes[0]!.release();
    await first;
    await Promise.resolve();
    await Promise.resolve();
  }
  expect(writes).toHaveLength(2);
  expect(writes[1]!.body.data.summary).toBe("latest description");
  expect(writes[1]!.body.expectedUserId).toBe(next);
  writes[1]!.release();
  if (next === "B") writes[0]!.release();
  await first;
  expect(await second).toBe(true);
});
