"""FastAPI backend for PDF RAG application with evidence highlights."""

import hashlib
import json
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional

import chromadb
from chromadb.utils import embedding_functions
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from docling.document_converter import DocumentConverter, PdfFormatOption
from docling.chunking import HybridChunker
from docling.datamodel.pipeline_options import PdfPipelineOptions
from docling.datamodel.base_models import InputFormat

from models import (
    IngestResponse,
    NormalizedRect,
    PageSpan,
    QueryRequest,
    QueryResponse,
    SourceChunk,
)

# Paths
BASE_DIR = Path(__file__).parent.parent
DATA_DIR = BASE_DIR / "data"
PDF_DIR = DATA_DIR / "pdfs"
CHROMA_DIR = DATA_DIR / "chroma"

# Ensure directories exist
PDF_DIR.mkdir(parents=True, exist_ok=True)
CHROMA_DIR.mkdir(parents=True, exist_ok=True)

# Initialize FastAPI
app = FastAPI(title="PDF RAG API", version="1.0.0")

# CORS for frontend dev server
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:55556",
        "http://127.0.0.1:55556",
        "http://localhost:55557",  # VS Code forwarded port
        "http://127.0.0.1:55557",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ChromaDB setup with sentence-transformers embeddings
embedding_fn = embedding_functions.SentenceTransformerEmbeddingFunction(
    model_name="all-MiniLM-L6-v2"
)
chroma_client = chromadb.PersistentClient(path=str(CHROMA_DIR))
chunks_collection = chroma_client.get_or_create_collection(
    name="chunks",
    embedding_function=embedding_fn,
    metadata={"hnsw:space": "cosine"}
)

# Docling converter (GPU auto-detected via CUDA_VISIBLE_DEVICES env var)
pipeline_options = PdfPipelineOptions()
pipeline_options.do_ocr = False  # Disable OCR for faster processing
converter = DocumentConverter(
    format_options={
        InputFormat.PDF: PdfFormatOption(pipeline_options=pipeline_options)
    }
)


def compute_sha256(file_bytes: bytes) -> str:
    """Compute SHA256 hash of file bytes."""
    return hashlib.sha256(file_bytes).hexdigest()


def normalize_bbox(
    bbox: tuple[float, float, float, float],
    page_width: float,
    page_height: float,
    origin: str = "bottom-left"
) -> NormalizedRect:
    """
    Convert a bounding box to normalized coordinates with top-left origin.

    Docling uses bottom-left origin (PDF standard), so we convert to top-left.
    bbox format: (left, bottom, right, top) in Docling/PDF coordinates
    """
    left, bottom, right, top = bbox

    # Normalize to 0..1
    x = left / page_width
    w = (right - left) / page_width

    if origin == "bottom-left":
        # Convert from bottom-left to top-left origin
        y = 1.0 - (top / page_height)
        h = (top - bottom) / page_height
    else:
        # Already top-left origin
        y = top / page_height
        h = (bottom - top) / page_height

    # Clamp values to valid range
    x = max(0.0, min(1.0, x))
    y = max(0.0, min(1.0, y))
    w = max(0.0, min(1.0 - x, w))
    h = max(0.0, min(1.0 - y, h))

    return NormalizedRect(x=x, y=y, w=w, h=h)


def merge_rects_on_same_line(rects: list[NormalizedRect], tolerance: float = 0.01) -> list[NormalizedRect]:
    """
    Merge rectangles that are on the same line (similar y position).
    Returns the union bounding box for overlapping line groups.
    """
    if not rects:
        return []

    # Sort by y position
    sorted_rects = sorted(rects, key=lambda r: r.y)
    merged = []
    current_group = [sorted_rects[0]]

    for rect in sorted_rects[1:]:
        # Check if on same line (y within tolerance)
        if abs(rect.y - current_group[0].y) < tolerance:
            current_group.append(rect)
        else:
            # Merge current group
            if current_group:
                min_x = min(r.x for r in current_group)
                min_y = min(r.y for r in current_group)
                max_x = max(r.x + r.w for r in current_group)
                max_y = max(r.y + r.h for r in current_group)
                merged.append(NormalizedRect(
                    x=min_x,
                    y=min_y,
                    w=max_x - min_x,
                    h=max_y - min_y
                ))
            current_group = [rect]

    # Don't forget last group
    if current_group:
        min_x = min(r.x for r in current_group)
        min_y = min(r.y for r in current_group)
        max_x = max(r.x + r.w for r in current_group)
        max_y = max(r.y + r.h for r in current_group)
        merged.append(NormalizedRect(
            x=min_x,
            y=min_y,
            w=max_x - min_x,
            h=max_y - min_y
        ))

    return merged


def extract_page_spans_from_chunk(chunk, doc) -> list[PageSpan]:
    """
    Extract page spans with normalized bounding boxes from a Docling chunk.

    Chunks from HybridChunker have:
    - chunk.meta.doc_items: list of DocItem objects
    - Each DocItem has .prov: list of ProvenanceItem
    - Each ProvenanceItem has .page_no and .bbox (BoundingBox with l, b, r, t)
    """
    page_rects: dict[int, list[NormalizedRect]] = {}

    # Get doc_items from chunk metadata (this is the correct API for HybridChunker)
    if hasattr(chunk, 'meta') and chunk.meta and hasattr(chunk.meta, 'doc_items'):
        doc_items = chunk.meta.doc_items

        for doc_item in doc_items:
            # Each DocItem has a 'prov' attribute (list of ProvenanceItem)
            if not hasattr(doc_item, 'prov') or not doc_item.prov:
                continue

            for prov_item in doc_item.prov:
                # Get page number
                page_no = getattr(prov_item, 'page_no', None)
                if page_no is None:
                    continue

                # Get bounding box
                bbox = getattr(prov_item, 'bbox', None)
                if bbox is None:
                    continue

                # Get page dimensions from document
                page_width = 612.0  # Default PDF width in points
                page_height = 792.0  # Default PDF height in points

                # Get actual page size from document
                if hasattr(doc, 'pages') and doc.pages:
                    page_info = doc.pages.get(page_no)
                    if page_info and hasattr(page_info, 'size') and page_info.size:
                        page_width = page_info.size.width
                        page_height = page_info.size.height

                # Extract bbox coordinates (BoundingBox has l, b, r, t attributes)
                if hasattr(bbox, 'l'):
                    bbox_tuple = (bbox.l, bbox.b, bbox.r, bbox.t)
                elif hasattr(bbox, 'as_tuple'):
                    bbox_tuple = bbox.as_tuple()
                elif isinstance(bbox, (list, tuple)) and len(bbox) >= 4:
                    bbox_tuple = tuple(bbox[:4])
                else:
                    continue

                normalized = normalize_bbox(bbox_tuple, page_width, page_height)

                if page_no not in page_rects:
                    page_rects[page_no] = []
                page_rects[page_no].append(normalized)

    # Build page spans with merged rects
    page_spans = []
    for page_no in sorted(page_rects.keys()):
        rects = merge_rects_on_same_line(page_rects[page_no])
        page_spans.append(PageSpan(
            page_number=page_no,
            rects=rects
        ))

    return page_spans


@app.post("/ingest", response_model=IngestResponse)
async def ingest_pdf(file: UploadFile = File(...)):
    """
    Ingest a PDF file: parse with Docling, chunk, embed, and store in ChromaDB.
    """
    if not file.filename or not file.filename.lower().endswith('.pdf'):
        raise HTTPException(status_code=400, detail="File must be a PDF")

    # Read file content
    file_bytes = await file.read()

    # Generate doc_id and compute hash
    doc_id = str(uuid.uuid4())
    sha256 = compute_sha256(file_bytes)

    # Save PDF to disk
    pdf_path = PDF_DIR / f"{doc_id}.pdf"
    pdf_path.write_bytes(file_bytes)

    try:
        # Parse PDF with Docling
        result = converter.convert(str(pdf_path))
        doc = result.document

        # Get page count
        page_count = len(doc.pages) if hasattr(doc, 'pages') and doc.pages else 1

        # Use Docling's HybridChunker (structure-aware)
        chunker = HybridChunker()
        chunks = list(chunker.chunk(doc))

        if not chunks:
            raise HTTPException(status_code=400, detail="No chunks extracted from PDF")

        # Process chunks and prepare for ChromaDB
        chunk_ids = []
        chunk_texts = []
        chunk_metadatas = []

        for i, chunk in enumerate(chunks):
            chunk_id = f"{doc_id}_chunk_{i}"
            chunk_text = chunk.text if hasattr(chunk, 'text') else str(chunk)

            # Skip empty chunks
            if not chunk_text.strip():
                continue

            # Extract page spans with bounding boxes
            page_spans = extract_page_spans_from_chunk(chunk, doc)

            # If no provenance found, try to infer from chunk metadata
            if not page_spans:
                # Default to page 1 with full-page highlight if no provenance
                page_spans = [PageSpan(
                    page_number=1,
                    rects=[NormalizedRect(x=0.1, y=0.1, w=0.8, h=0.05)]
                )]

            chunk_ids.append(chunk_id)
            chunk_texts.append(chunk_text)
            chunk_metadatas.append({
                "doc_id": doc_id,
                "chunk_id": chunk_id,
                "filename": file.filename,
                "page_spans": json.dumps([ps.model_dump() for ps in page_spans])
            })

        # Upsert to ChromaDB
        if chunk_ids:
            chunks_collection.upsert(
                ids=chunk_ids,
                documents=chunk_texts,
                metadatas=chunk_metadatas
            )

        return IngestResponse(
            doc_id=doc_id,
            filename=file.filename,
            chunk_count=len(chunk_ids),
            page_count=page_count
        )

    except Exception as e:
        # Clean up on error
        if pdf_path.exists():
            pdf_path.unlink()
        raise HTTPException(status_code=500, detail=f"Error processing PDF: {str(e)}")


@app.post("/query", response_model=QueryResponse)
async def query_document(request: QueryRequest):
    """
    Query a document with a question, return relevant chunks with highlight coordinates.
    """
    # Verify document exists
    pdf_path = PDF_DIR / f"{request.doc_id}.pdf"
    if not pdf_path.exists():
        raise HTTPException(status_code=404, detail=f"Document {request.doc_id} not found")

    # Query ChromaDB with doc_id filter
    results = chunks_collection.query(
        query_texts=[request.question],
        n_results=request.top_k,
        where={"doc_id": request.doc_id},
        include=["documents", "metadatas", "distances"]
    )

    # Build response
    sources = []
    all_text_parts = []

    if results and results['ids'] and results['ids'][0]:
        for i, chunk_id in enumerate(results['ids'][0]):
            text = results['documents'][0][i] if results['documents'] else ""
            metadata = results['metadatas'][0][i] if results['metadatas'] else {}
            distance = results['distances'][0][i] if results['distances'] else 1.0

            # Convert distance to similarity score (cosine distance to similarity)
            score = 1.0 - distance

            # Parse page_spans from metadata
            page_spans_json = metadata.get('page_spans', '[]')
            try:
                page_spans_data = json.loads(page_spans_json)
                page_spans = [PageSpan(**ps) for ps in page_spans_data]
            except (json.JSONDecodeError, ValueError):
                page_spans = []

            sources.append(SourceChunk(
                chunk_id=chunk_id,
                text=text[:500] + "..." if len(text) > 500 else text,
                score=score,
                page_spans=page_spans
            ))

            all_text_parts.append(text)

    # Create answer stub by concatenating top chunks
    answer_stub = "\n\n---\n\n".join(all_text_parts[:3]) if all_text_parts else "No relevant content found."

    return QueryResponse(
        doc_id=request.doc_id,
        question=request.question,
        answer_stub=answer_stub,
        sources=sources
    )


@app.get("/pdf/{doc_id}")
async def get_pdf(doc_id: str):
    """
    Serve a PDF file by doc_id.
    """
    pdf_path = PDF_DIR / f"{doc_id}.pdf"
    if not pdf_path.exists():
        raise HTTPException(status_code=404, detail=f"PDF {doc_id} not found")

    return FileResponse(
        path=pdf_path,
        media_type="application/pdf",
        filename=f"{doc_id}.pdf"
    )


@app.get("/documents")
async def list_documents():
    """
    List all ingested documents.
    """
    documents = []
    for pdf_file in PDF_DIR.glob("*.pdf"):
        doc_id = pdf_file.stem
        # Get chunk count from ChromaDB
        try:
            results = chunks_collection.get(
                where={"doc_id": doc_id},
                include=["metadatas"]
            )
            chunk_count = len(results['ids']) if results['ids'] else 0
            filename = results['metadatas'][0].get('filename', pdf_file.name) if results['metadatas'] else pdf_file.name
        except Exception:
            chunk_count = 0
            filename = pdf_file.name

        documents.append({
            "doc_id": doc_id,
            "filename": filename,
            "chunk_count": chunk_count
        })

    return {"documents": documents}


@app.get("/health")
async def health_check():
    """Health check endpoint."""
    return {"status": "healthy"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=55555)
