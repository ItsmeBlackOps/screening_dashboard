'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
// npm i docx-preview
import { renderAsync } from 'docx-preview';

export default function UniversalDocViewer({ fileUrl, fileName = 'document' }) {
  const [blob, setBlob] = useState(null);
  const [objectUrl, setObjectUrl] = useState(null);
  const [error, setError] = useState(null);
  const docxContainerRef = useRef(null);

  const ext = useMemo(() => {
    try {
      const u = new URL(fileUrl);
      const path = u.pathname.toLowerCase();
      if (path.endsWith('.pdf')) return 'pdf';
      if (path.endsWith('.docx')) return 'docx';
    } catch (e) {}
    return null;
  }, [fileUrl]);

  useEffect(() => {
    let revoke = null;
    (async () => {
      try {
        setError(null);
        const res = await fetch(fileUrl);
        if (!res.ok) throw new Error(`Fetch failed: ${res.status} ${res.statusText}`);
        const rawBlob = await res.blob();
        let finalBlob = rawBlob;
        if (ext === 'pdf') {
          finalBlob = new Blob([rawBlob], { type: 'application/pdf' });
        } else if (ext === 'docx') {
          finalBlob = new Blob([rawBlob], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
        }
        setBlob(finalBlob);
        const url = URL.createObjectURL(finalBlob);
        revoke = url;
        setObjectUrl(url);
      } catch (e) {
        setError(e?.message || 'Failed to load file');
      }
    })();
    return () => {
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [fileUrl, ext]);

  useEffect(() => {
    const container = docxContainerRef.current;
    if (!container || !blob || ext !== 'docx') return;
    container.innerHTML = '';
    renderAsync(blob, container).catch((err) => setError(err?.message || 'DOCX render failed'));
  }, [blob, ext]);

  const onDownload = () => {
    if (!objectUrl) return;
    const a = document.createElement('a');
    const suggested = ext ? `${fileName}.${ext}` : fileName;
    a.href = objectUrl;
    a.download = suggested;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  if (error) {
    return (
      <div style={{ padding: 12, borderRadius: 8, border: '1px solid #ef4444', background: '#fef2f2', color: '#991b1b' }}>
        <p style={{ fontWeight: 600 }}>Couldn’t load the file.</p>
        <p style={{ fontSize: 14 }}>{error}</p>
        <p style={{ marginTop: 8, fontSize: 14 }}>
          Try downloading directly:&nbsp;
          <a style={{ textDecoration: 'underline' }} href={fileUrl} target="_blank" rel="noreferrer">Open original URL</a>
        </p>
      </div>
    );
  }

  if (!blob || !objectUrl) return <p>Loading document…</p>;

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button onClick={onDownload} className="btn">Download</button>
        {ext === 'pdf' && (
          <a
            href={`https://mozilla.github.io/pdf.js/web/viewer.html?file=${encodeURIComponent(fileUrl)}`}
            target="_blank"
            rel="noreferrer"
            className="btn"
          >
            Open in PDF.js Viewer
          </a>
        )}
        {ext === 'docx' && (
          <a
            href={`https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(fileUrl)}`}
            target="_blank"
            rel="noreferrer"
            className="btn"
          >
            Open in Office Web Viewer
          </a>
        )}
      </div>

      {ext === 'pdf' ? (
        <iframe title="PDF" src={objectUrl} className="embed-frame" />
      ) : ext === 'docx' ? (
        <div ref={docxContainerRef} style={{ width: '100%', height: '85vh', overflow: 'auto', border: '1px solid #1e293b', padding: 16, background: 'white', color: 'black' }} />
      ) : (
        <div>
          <p>Unsupported preview type. You can still download:</p>
          <a href={objectUrl} download={fileName} className="btn">Download file</a>
        </div>
      )}
    </div>
  );
}

