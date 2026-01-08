/**
 * API client for the PDF RAG backend.
 */

import type { DocumentInfo, IngestResponse, QueryResponse } from './types';

// If using VS Code port forwarding, backend 55555 may be forwarded to 55556
const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:55556';

export async function ingestPdf(file: File): Promise<IngestResponse> {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(`${API_BASE}/ingest`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Upload failed' }));
    throw new Error(error.detail || 'Failed to ingest PDF');
  }

  return response.json();
}

export async function queryDocument(
  docId: string,
  question: string,
  topK: number = 5
): Promise<QueryResponse> {
  const response = await fetch(`${API_BASE}/query`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      doc_id: docId,
      question: question,
      top_k: topK,
    }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Query failed' }));
    throw new Error(error.detail || 'Failed to query document');
  }

  return response.json();
}

export async function listDocuments(): Promise<DocumentInfo[]> {
  const response = await fetch(`${API_BASE}/documents`);

  if (!response.ok) {
    throw new Error('Failed to fetch documents');
  }

  const data = await response.json();
  return data.documents;
}

export function getPdfUrl(docId: string): string {
  return `${API_BASE}/pdf/${docId}`;
}
