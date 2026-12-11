import React, { useEffect, useRef, useState } from 'react';
import { Camera, ChevronDown, ChevronUp, FileImage, Images, Loader2, RotateCcw, Trash2, X } from 'lucide-react';
import { jsPDF } from 'jspdf';

type CapturedPage = { id: string; file: File; previewUrl: string };

const MAX_PAGE_SIZE = 25 * 1024 * 1024;
const MAX_PAGES = 40;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('One of the pages could not be opened. Please retake it.')); };
    image.src = url;
  });
}

async function compressPage(file: File): Promise<{ data: string; width: number; height: number }> {
  const image = await loadImage(file);
  const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser could not prepare the scanned page.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { data: canvas.toDataURL('image/jpeg', 0.78), width: canvas.width, height: canvas.height };
}

export default function PhonePaperScanner({ onComplete, onCancel }: { onComplete: (file: File) => void; onCancel: () => void }) {
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const [pages, setPages] = useState<CapturedPage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pagesRef = useRef(pages);
  useEffect(() => { pagesRef.current = pages; }, [pages]);
  useEffect(() => () => { pagesRef.current.forEach(page => URL.revokeObjectURL(page.previewUrl)); }, []);

  const addFiles = (files: FileList | File[] | null) => {
    if (!files?.length) return;
    const incoming = Array.from(files).filter(file => file.type.startsWith('image/'));
    if (incoming.length !== files.length) setError('Only image files can be added as scanned pages.');
    if (incoming.some(file => file.size > MAX_PAGE_SIZE)) {
      setError('Each image must be smaller than 25 MB. Choose a smaller image or take another photo.');
      return;
    }
    setPages(current => {
      const room = MAX_PAGES - current.length;
      const accepted = incoming.slice(0, room).map(file => ({ id: crypto.randomUUID(), file, previewUrl: URL.createObjectURL(file) }));
      if (incoming.length > room) setError('A paper can contain up to 40 pages.');
      return [...current, ...accepted];
    });
    if (incoming.length && incoming.every(file => file.size <= MAX_PAGE_SIZE)) setError('');
    if (cameraInput.current) cameraInput.current.value = '';
    if (galleryInput.current) galleryInput.current.value = '';
  };

  const movePage = (index: number, direction: -1 | 1) => {
    setPages(current => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  };

  const removePage = (id: string) => setPages(current => {
    const removed = current.find(page => page.id === id);
    if (removed) URL.revokeObjectURL(removed.previewUrl);
    return current.filter(page => page.id !== id);
  });

  const finishPaper = async () => {
    if (!pages.length || busy) return;
    setBusy(true);
    setError('');
    try {
      let pdf: jsPDF | null = null;
      for (let index = 0; index < pages.length; index += 1) {
        const image = await compressPage(pages[index].file);
        const landscape = image.width > image.height;
        const orientation = landscape ? 'landscape' : 'portrait';
        if (!pdf) pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true });
        else pdf.addPage('a4', orientation);
        const pageWidth = landscape ? 297 : 210;
        const pageHeight = landscape ? 210 : 297;
        const margin = 7;
        const fit = Math.min((pageWidth - margin * 2) / image.width, (pageHeight - margin * 2) / image.height);
        const width = image.width * fit;
        const height = image.height * fit;
        pdf.addImage(image.data, 'JPEG', (pageWidth - width) / 2, (pageHeight - height) / 2, width, height, undefined, 'FAST');
      }
      if (!pdf) return;
      const blob = pdf.output('blob');
      if (blob.size > 25 * 1024 * 1024) {
        setError('This combined PDF is larger than 25 MB. Remove a page or capture the pages again at a lower image size.');
        return;
      }
      const file = new File([blob], 'scanned-student-paper.pdf', { type: 'application/pdf', lastModified: Date.now() });
      pages.forEach(page => URL.revokeObjectURL(page.previewUrl));
      onComplete(file);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not combine these pages. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="phone-scanner" aria-label="Scan a student's paper">
      <div className="phone-scanner-heading">
        <div><span className="eyebrow">MOBILE PAPER CAPTURE</span><h3>Scan one student's paper</h3><p>Capture every page in order. RedPen will bundle them into one PDF.</p></div>
        <button type="button" className="icon-button" onClick={onCancel} aria-label="Close scanner"><X size={17}/></button>
      </div>
      <div className="phone-scanner-actions">
        <button type="button" className="primary-button" onClick={() => cameraInput.current?.click()}><Camera size={16}/> Take photo</button>
        <button type="button" className="secondary-button" onClick={() => galleryInput.current?.click()}><Images size={16}/> Add from gallery</button>
        <input ref={cameraInput} className="scanner-hidden-input" type="file" accept="image/*" capture="environment" onChange={event => addFiles(event.target.files)}/>
        <input ref={galleryInput} className="scanner-hidden-input" type="file" accept="image/*" multiple onChange={event => addFiles(event.target.files)}/>
      </div>
      <div className="phone-scanner-tip"><Camera size={14}/> Photograph one page at a time. After each photo, choose <strong>Take photo</strong> again to add the next page.</div>
      {pages.length > 0 ? <div className="scanner-pages">
        <div className="scanner-pages-heading"><strong>{pages.length} {pages.length === 1 ? 'page' : 'pages'} captured</strong><span>Use arrows to correct the page order.</span></div>
        <div className="scanner-page-grid">{pages.map((page, index) => <article className="scanner-page" key={page.id}>
          <img src={page.previewUrl} alt={'Captured page ' + (index + 1)}/>
          <div className="scanner-page-footer"><strong>Page {index + 1}</strong><div>
            <button type="button" className="scanner-icon-button" onClick={() => movePage(index, -1)} disabled={index === 0} aria-label={'Move page ' + (index + 1) + ' up'}><ChevronUp size={15}/></button>
            <button type="button" className="scanner-icon-button" onClick={() => movePage(index, 1)} disabled={index === pages.length - 1} aria-label={'Move page ' + (index + 1) + ' down'}><ChevronDown size={15}/></button>
            <button type="button" className="scanner-icon-button scanner-remove" onClick={() => removePage(page.id)} aria-label={'Remove page ' + (index + 1)}><Trash2 size={14}/></button>
          </div></div>
        </article>)}</div>
      </div> : <div className="scanner-empty"><FileImage size={25}/><strong>No pages captured yet</strong><span>Your first photo will appear here. You can add more pages before finishing.</span></div>}
      {error && <p className="scanner-error" role="alert">{error}</p>}
      <div className="phone-scanner-footer"><button type="button" className="text-action" onClick={onCancel}><RotateCcw size={14}/> Cancel scan</button><button type="button" className="primary-button" onClick={() => void finishPaper()} disabled={!pages.length || busy}>{busy ? <><Loader2 size={15} className="scanner-spin"/> Creating PDF…</> : <><FileImage size={15}/> Finish student paper · {pages.length} {pages.length === 1 ? 'page' : 'pages'}</>}</button></div>
    </section>
  );
}
