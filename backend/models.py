"""Data models for the PDF RAG application."""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


class NormalizedRect(BaseModel):
    """A bounding box in normalized coordinates (0..1), top-left origin."""
    x: float = Field(..., ge=0, le=1, description="Left edge (0..1)")
    y: float = Field(..., ge=0, le=1, description="Top edge (0..1)")
    w: float = Field(..., ge=0, le=1, description="Width (0..1)")
    h: float = Field(..., ge=0, le=1, description="Height (0..1)")


class PageSpan(BaseModel):
    """Provenance for a chunk on a specific page."""
    page_number: int = Field(..., ge=1, description="1-based page number")
    rects: list[NormalizedRect] = Field(default_factory=list)
    confidence: Optional[float] = Field(None, ge=0, le=1)


class Chunk(BaseModel):
    """A text chunk with provenance information."""
    chunk_id: str
    doc_id: str
    text: str
    page_spans: list[PageSpan]


class Document(BaseModel):
    """A document record."""
    doc_id: str
    filename: str
    sha256: str
    created_at: datetime


# Request/Response models

class IngestResponse(BaseModel):
    """Response from /ingest endpoint."""
    doc_id: str
    filename: str
    chunk_count: int
    page_count: int


class QueryRequest(BaseModel):
    """Request for /query endpoint."""
    doc_id: str
    question: str
    top_k: int = Field(default=5, ge=1, le=20)


class SourceChunk(BaseModel):
    """A source chunk returned from query."""
    chunk_id: str
    text: str
    score: float
    page_spans: list[PageSpan]


class QueryResponse(BaseModel):
    """Response from /query endpoint."""
    doc_id: str
    question: str
    answer_stub: str
    sources: list[SourceChunk]
