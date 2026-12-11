// P8-01 spike: runs inside LibreOffice's main thread (the first worker, -sPROXY_TO_PTHREAD), loaded
// through Module.uno_scripts. Converts files that the page has written into the in-memory file
// system to PDF with the UNO API, and sends timings and the PDF bytes back over the uno main port.
/* global Module */
Module.uno_init.then(function () {
  const css = Module.uno.com.sun.star;
  const ctx = Module.getUnoComponentContext();
  const loader = css.frame.XComponentLoader.query(css.frame.Desktop.create(ctx));
  const files = css.ucb.SimpleFileAccess.create(ctx);
  const port = Module.uno_mainPort;

  function props(list) {
    return new Module.uno_Sequence_com$sun$star$beans$PropertyValue(
      list.map(([name, type, value]) => ({
        Name: name,
        Handle: 0,
        Value: new Module.uno_Any(type, value),
        State: css.beans.PropertyState.DIRECT_VALUE,
      })),
    );
  }

  function readAll(url) {
    const stream = files.openFileRead(url);
    const size = files.getSize(url);
    const out = new Uint8Array(size);
    const buf = new Module.uno_InOutParam_sequence_byte();
    let off = 0;
    for (;;) {
      const n = stream.readBytes(buf, 1 << 16);
      if (n <= 0) break;
      const seq = buf.val;
      for (let i = 0; i < n; i++) out[off + i] = seq.get(i) & 0xff;
      seq.delete();
      off += n;
    }
    stream.closeInput();
    buf.delete();
    return out.subarray(0, off);
  }

  port.onmessage = function (e) {
    const { id, inUrl, outUrl, filter } = e.data;
    try {
      const t0 = performance.now();
      const loadArgs = props([['Hidden', Module.uno_Type.Boolean(), true]]);
      const doc = loader.loadComponentFromURL(inUrl, '_blank', 0, loadArgs);
      const t1 = performance.now();
      const storeArgs = props([['FilterName', Module.uno_Type.String(), filter]]);
      css.frame.XStorable.query(doc).storeToURL(outUrl, storeArgs);
      const t2 = performance.now();
      css.util.XCloseable.query(doc).close(true);
      const t3 = performance.now();
      const pdf = readAll(outUrl);
      files.kill(outUrl);
      files.kill(inUrl);
      port.postMessage(
        { id, ok: true, loadMs: t1 - t0, exportMs: t2 - t1, closeMs: t3 - t2, pdf },
        [pdf.buffer],
      );
    } catch (err) {
      let msg = String(err);
      try {
        const any = Module.catchUnoException(err);
        msg = 'UNO ' + any.get().Message;
      } catch {
        /* not a UNO exception */
      }
      port.postMessage({ id, ok: false, error: msg });
    }
  };
  port.postMessage({ cmd: 'ready', at: performance.timeOrigin + performance.now() });
});
