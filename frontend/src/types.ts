/**
 * Type definitions for the PDF RAG application.
 */

export interface NormalizedRect {
  x: number;  // Left edge (0..1)
  y: number;  // Top edge (0..1)
  w: number;  // Width (0..1)
  h: number;  // Height (0..1)
}

export interface PageSpan {
  page_number: number;  // 1-based page number
  rects: NormalizedRect[];
  confidence?: number;
}

export interface SourceChunk {
  chunk_id: string;
  text: string;
  score: number;
  page_spans: PageSpan[];
}

export interface IngestResponse {
  doc_id: string;
  filename: string;
  chunk_count: number;
  page_count: number;
}

export interface QueryResponse {
  doc_id: string;
  question: string;
  answer_stub: string;
  sources: SourceChunk[];
}

export interface DocumentInfo {
  doc_id: string;
  filename: string;
  chunk_count: number;
}

export interface Highlight {
  chunkId: string;
  pageNumber: number;
  rects: NormalizedRect[];
  color: string;
}
