/**
 * PDF Viewer component with highlight overlay support.
 */

import { useEffect, useRef, useState, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { Highlight, NormalizedRect } from '../types';

// Configure PDF.js worker
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.mjs',
  import.meta.url
).toString();

interface PageInfo {
  pageNumber: number;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  scale: number;
}

interface PdfViewerProps {
  pdfUrl: string | null;
  highlights: Highlight[];
  onPageChange?: (pageNumber: number) => void;
  scrollToPage?: number;
}

// Color palette for highlights
const HIGHLIGHT_COLORS = [
  'rgba(255, 235, 59, 0.4)',   // Yellow
  'rgba(76, 175, 80, 0.4)',    // Green
  'rgba(33, 150, 243, 0.4)',   // Blue
  'rgba(255, 152, 0, 0.4)',    // Orange
  'rgba(156, 39, 176, 0.4)',   // Purple
];

export function PdfViewer({ pdfUrl, highlights, scrollToPage }: PdfViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pages, setPages] = useState<PageInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  // Load PDF document
  useEffect(() => {
    if (!pdfUrl) {
      setPdfDoc(null);
      setPages([]);
      return;
    }

    setLoading(true);
    setError(null);

    const loadingTask = pdfjsLib.getDocument(pdfUrl);

    loadingTask.promise
      .then((doc) => {
        setPdfDoc(doc);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Error loading PDF:', err);
        setError('Failed to load PDF');
        setLoading(false);
      });

    return () => {
      loadingTask.destroy();
    };
  }, [pdfUrl]);

  // Render all pages
  useEffect(() => {
    if (!pdfDoc) return;

    const renderPages = async () => {
      const pageInfos: PageInfo[] = [];
      const scale = 1.5;

      for (let i = 1; i <= pdfDoc.numPages; i++) {
        const page: PDFPageProxy = await pdfDoc.getPage(i);
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');

        if (!context) continue;

        canvas.width = viewport.width;
        canvas.height = viewport.height;

        await page.render({
          canvasContext: context,
          viewport: viewport,
        }).promise;

        pageInfos.push({
          pageNumber: i,
          canvas,
          width: viewport.width,
          height: viewport.height,
          scale,
        });
      }

      setPages(pageInfos);
    };

    renderPages();
  }, [pdfDoc]);

  // Scroll to page when requested
  useEffect(() => {
    if (scrollToPage && pageRefs.current.has(scrollToPage)) {
      const pageEl = pageRefs.current.get(scrollToPage);
      pageEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [scrollToPage]);

  // Get highlights for a specific page
  const getHighlightsForPage = useCallback(
    (pageNumber: number): { rects: NormalizedRect[]; color: string; chunkId: string }[] => {
      return highlights
        .filter((h) => h.pageNumber === pageNumber)
        .map((h) => ({
          rects: h.rects,
          color: h.color,
          chunkId: h.chunkId,
        }));
    },
    [highlights]
  );

  // Convert normalized rect to pixel coordinates
  const rectToPixels = (
    rect: NormalizedRect,
    pageWidth: number,
    pageHeight: number
  ): { left: number; top: number; width: number; height: number } => {
    return {
      left: rect.x * pageWidth,
      top: rect.y * pageHeight,
      width: rect.w * pageWidth,
      height: rect.h * pageHeight,
    };
  };

  if (!pdfUrl) {
    return (
      <div className="pdf-placeholder">
        <p>Upload a PDF to view it here</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="pdf-loading">
        <p>Loading PDF...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="pdf-error">
        <p>{error}</p>
      </div>
    );
  }

  return (
    <div className="pdf-viewer" ref={containerRef}>
      {pages.map((page) => {
        const pageHighlights = getHighlightsForPage(page.pageNumber);

        return (
          <div
            key={page.pageNumber}
            ref={(el) => {
              if (el) pageRefs.current.set(page.pageNumber, el);
            }}
            className="pdf-page-container"
            style={{
              position: 'relative',
              marginBottom: '16px',
            }}
          >
            <div className="pdf-page-number">Page {page.pageNumber}</div>

            {/* PDF Canvas */}
            <canvas
              ref={(el) => {
                if (el && page.canvas) {
                  const ctx = el.getContext('2d');
                  if (ctx) {
                    el.width = page.canvas.width;
                    el.height = page.canvas.height;
                    ctx.drawImage(page.canvas, 0, 0);
                  }
                }
              }}
              style={{
                display: 'block',
                boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
              }}
            />

            {/* Highlight Overlay Layer */}
            <div
              className="highlight-layer"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: page.width,
                height: page.height,
                pointerEvents: 'none',
              }}
            >
              {pageHighlights.map((highlight, hIndex) =>
                highlight.rects.map((rect, rIndex) => {
                  const pixels = rectToPixels(rect, page.width, page.height);
                  return (
                    <div
                      key={`${highlight.chunkId}-${hIndex}-${rIndex}`}
                      className="highlight-rect"
                      style={{
                        position: 'absolute',
                        left: pixels.left,
                        top: pixels.top,
                        width: pixels.width,
                        height: pixels.height,
                        backgroundColor: highlight.color,
                        pointerEvents: 'none',
                        borderRadius: '2px',
                      }}
                    />
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export { HIGHLIGHT_COLORS };
