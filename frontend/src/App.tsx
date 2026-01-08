/**
 * Main application component for PDF RAG viewer.
 */

import { useState, useCallback, useEffect } from 'react';
import { PdfViewer, HIGHLIGHT_COLORS } from './components/PdfViewer';
import { ingestPdf, queryDocument, getPdfUrl, listDocuments } from './api';
import type { Highlight, SourceChunk, DocumentInfo, IngestResponse } from './types';
import './App.css';

function App() {
  // Document state
  const [currentDocId, setCurrentDocId] = useState<string | null>(null);
  const [currentFilename, setCurrentFilename] = useState<string>('');
  const [documents, setDocuments] = useState<DocumentInfo[]>([]);

  // Query state
  const [question, setQuestion] = useState('');
  const [sources, setSources] = useState<SourceChunk[]>([]);
  const [answerStub, setAnswerStub] = useState('');

  // UI state
  const [uploading, setUploading] = useState(false);
  const [querying, setQuerying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [scrollToPage, setScrollToPage] = useState<number | undefined>();

  // Load documents on mount
  const loadDocuments = useCallback(async () => {
    try {
      const docs = await listDocuments();
      setDocuments(docs);
    } catch (err) {
      console.error('Failed to load documents:', err);
    }
  }, []);

  // Initialize
  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  // Handle file upload
  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setError(null);

    try {
      const result: IngestResponse = await ingestPdf(file);
      setCurrentDocId(result.doc_id);
      setCurrentFilename(result.filename);
      setSources([]);
      setHighlights([]);
      setAnswerStub('');
      setQuestion('');
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      // Reset the input
      event.target.value = '';
    }
  };

  // Handle document selection
  const handleSelectDocument = (doc: DocumentInfo) => {
    setCurrentDocId(doc.doc_id);
    setCurrentFilename(doc.filename);
    setSources([]);
    setHighlights([]);
    setAnswerStub('');
    setQuestion('');
  };

  // Handle query
  const handleQuery = async () => {
    if (!currentDocId || !question.trim()) return;

    setQuerying(true);
    setError(null);

    try {
      const result = await queryDocument(currentDocId, question.trim());
      setSources(result.sources);
      setAnswerStub(result.answer_stub);

      // Convert sources to highlights with colors
      const newHighlights: Highlight[] = [];
      result.sources.forEach((source, index) => {
        const color = HIGHLIGHT_COLORS[index % HIGHLIGHT_COLORS.length];
        source.page_spans.forEach((span) => {
          newHighlights.push({
            chunkId: source.chunk_id,
            pageNumber: span.page_number,
            rects: span.rects,
            color,
          });
        });
      });
      setHighlights(newHighlights);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Query failed');
    } finally {
      setQuerying(false);
    }
  };

  // Handle clicking on a source to scroll to its page
  const handleSourceClick = (source: SourceChunk) => {
    if (source.page_spans.length > 0) {
      setScrollToPage(source.page_spans[0].page_number);
      // Reset scroll trigger after a short delay
      setTimeout(() => setScrollToPage(undefined), 100);
    }
  };

  return (
    <div className="app">
      <header className="header">
        <h1>PDF RAG Viewer</h1>
        <p>Upload a PDF, ask questions, and see evidence highlights</p>
      </header>

      <div className="main-container">
        {/* Left Panel: Controls and Sources */}
        <div className="left-panel">
          {/* Upload Section */}
          <section className="section">
            <h2>Upload PDF</h2>
            <label className="upload-btn">
              {uploading ? 'Uploading...' : 'Choose PDF'}
              <input
                type="file"
                accept=".pdf"
                onChange={handleUpload}
                disabled={uploading}
                hidden
              />
            </label>
            {currentFilename && (
              <p className="current-file">Current: {currentFilename}</p>
            )}
          </section>

          {/* Documents List */}
          {documents.length > 0 && (
            <section className="section">
              <h2>Documents</h2>
              <ul className="doc-list">
                {documents.map((doc) => (
                  <li
                    key={doc.doc_id}
                    className={`doc-item ${doc.doc_id === currentDocId ? 'active' : ''}`}
                    onClick={() => handleSelectDocument(doc)}
                  >
                    <span className="doc-name">{doc.filename}</span>
                    <span className="doc-chunks">{doc.chunk_count} chunks</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Query Section */}
          {currentDocId && (
            <section className="section">
              <h2>Ask a Question</h2>
              <div className="query-input">
                <textarea
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Enter your question..."
                  rows={3}
                />
                <button
                  onClick={handleQuery}
                  disabled={querying || !question.trim()}
                  className="query-btn"
                >
                  {querying ? 'Searching...' : 'Search'}
                </button>
              </div>
            </section>
          )}

          {/* Error Display */}
          {error && (
            <div className="error-message">
              {error}
            </div>
          )}

          {/* Answer Stub */}
          {answerStub && (
            <section className="section">
              <h2>Answer</h2>
              <div className="answer-stub">
                {answerStub.substring(0, 500)}
                {answerStub.length > 500 && '...'}
              </div>
            </section>
          )}

          {/* Sources List */}
          {sources.length > 0 && (
            <section className="section">
              <h2>Sources ({sources.length})</h2>
              <ul className="sources-list">
                {sources.map((source, index) => (
                  <li
                    key={source.chunk_id}
                    className="source-item"
                    onClick={() => handleSourceClick(source)}
                    style={{
                      borderLeft: `4px solid ${HIGHLIGHT_COLORS[index % HIGHLIGHT_COLORS.length].replace('0.4', '1')}`,
                    }}
                  >
                    <div className="source-header">
                      <span className="source-score">
                        Score: {(source.score * 100).toFixed(1)}%
                      </span>
                      <span className="source-pages">
                        Page{source.page_spans.length > 1 ? 's' : ''}: {source.page_spans.map((s) => s.page_number).join(', ')}
                      </span>
                    </div>
                    <div className="source-text">{source.text}</div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Right Panel: PDF Viewer */}
        <div className="right-panel">
          <PdfViewer
            pdfUrl={currentDocId ? getPdfUrl(currentDocId) : null}
            highlights={highlights}
            scrollToPage={scrollToPage}
          />
        </div>
      </div>
    </div>
  );
}

export default App;
