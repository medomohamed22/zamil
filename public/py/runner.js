/*
 * Runs Python for Zamil inside a sandboxed frame. The frame has no origin, so
 * code here can't reach the user's chats, account or storage, and its content
 * policy only lets it load files of this site. A worker does the work, so a
 * runaway loop can be stopped by ending the worker.
 */
(() => {
  const base = new URL("/pyodide/", location.href).href;

  function workerMain() {
    let ready = null;
    const load = (home) =>
      (ready ??= (async () => {
        importScripts(home + "pyodide.js");
        return loadPyodide({ indexURL: home });
      })());
    self.onmessage = async (e) => {
      const { code, files, home } = e.data;
      const out = { stdout: "", stderr: "" };
      const add = (k) => (s) => {
        if (out[k].length < 20000) out[k] += s + "\n";
      };
      let py;
      try {
        py = await load(home);
        await py.loadPackagesFromImports(code);
        if (/openpyxl|read_excel|to_excel|ExcelWriter|\.xlsx/.test(code)) {
          await py.loadPackage(["et_xmlfile-2.0.0-py3-none-any.whl", "openpyxl-3.1.5-py2.py3-none-any.whl"].map((f) => home + f));
        }
      } catch (err) {
        postMessage({ unavailable: true, stderr: String(err).slice(0, 500) });
        return;
      }
      postMessage({ started: true });
      py.setStdout({ batched: add("stdout") });
      py.setStderr({ batched: add("stderr") });
      let ok = true;
      const globals = py.globals.get("dict")();
      try {
        globals.set("__name__", "__main__");
        py.runPython("import os, shutil\nfor d in ('/tmp/in','/tmp/out'):\n    shutil.rmtree(d, ignore_errors=True); os.makedirs(d)\nos.chdir('/tmp')");
        for (const f of files) py.FS.writeFile("/tmp/in/" + f.name.replace(/[/\\]/g, "_"), new Uint8Array(f.data));
        await py.runPythonAsync(code, { globals });
      } catch (err) {
        ok = false;
        out.stderr += String(err && err.message ? err.message : err).slice(-4000);
      } finally {
        globals.destroy();
      }
      const made = [];
      let room = 2500000;
      for (const name of py.FS.readdir("/tmp/out")) {
        if (name === "." || name === ".." || made.length >= 6) continue;
        const p = "/tmp/out/" + name;
        if (!py.FS.isFile(py.FS.stat(p).mode)) continue;
        const data = py.FS.readFile(p);
        if (data.length > room) {
          out.stderr += "\n" + name + " is too large to return (2.5 MB in total).";
          continue;
        }
        room -= data.length;
        made.push({ name, data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) });
      }
      postMessage({ done: true, ok, stdout: out.stdout, stderr: out.stderr, files: made }, made.map((f) => f.data));
    };
  }

  let worker = null;
  const LOAD_MS = 70000;
  const RUN_MS = 45000;

  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data || e.data.type !== "run") return;
    const { id, code, files, version } = e.data;
    const reply = (r) => parent.postMessage({ type: "result", id, ...r }, "*");
    const end = (r) => {
      clearTimeout(timer);
      worker.onmessage = worker.onerror = null;
      reply(r);
    };
    const kill = (r) => {
      worker.terminate();
      const w = worker;
      worker = null;
      w.onmessage = w.onerror = null;
      reply(r);
    };
    let timer;
    try {
      worker ??= new Worker(URL.createObjectURL(new Blob([`(${workerMain})()`], { type: "text/javascript" })));
    } catch (err) {
      reply({ unavailable: true, stderr: String(err) });
      return;
    }
    timer = setTimeout(() => kill({ unavailable: true, stderr: "Python took too long to load." }), LOAD_MS);
    worker.onerror = (ev) => {
      clearTimeout(timer);
      kill({ unavailable: true, stderr: ev.message || "worker failed" });
    };
    worker.onmessage = (ev) => {
      const d = ev.data;
      if (d.unavailable) return end({ unavailable: true, stderr: d.stderr });
      if (d.started) {
        clearTimeout(timer);
        timer = setTimeout(() => kill({ ok: false, stdout: "", stderr: `Stopped: the code ran longer than ${RUN_MS / 1000} seconds.` }), RUN_MS);
        return;
      }
      if (d.done) end({ ok: d.ok, stdout: d.stdout, stderr: d.stderr, files: d.files });
    };
    worker.postMessage({ code, files, home: `${base}${version}/` });
  });
  parent.postMessage({ type: "ready" }, "*");
})();
