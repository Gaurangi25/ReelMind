import { supabase } from "./supabase";
import { processFile as processPdf } from "./fileProcessor";
import { validateFile, extension, baseName, safeMime } from "./fileTypes";
import { indexPdf } from "./pdfSearch";

const BUCKET = "user-documents";
export const MAX_PDF_SIZE = 20 * 1024 * 1024;

// Get the currently authenticated user.
async function requireUser() {
  if (!supabase) {
    throw new Error("Supabase is not configured.");
  }

  const { data, error } = await supabase.auth.getUser();

  if (error || !data?.user) {
    throw new Error("Please sign in to manage documents.");
  }

  return data.user;
}

async function savePdfThumbnail(userId, documentId, thumbnail) {
  if (!thumbnail) return null;

  const thumbnailPath = `${userId}/${documentId}-thumbnail.jpg`;

  const response = await fetch(thumbnail);
  const blob = await response.blob();

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(thumbnailPath, blob, {
      contentType: "image/jpeg",
      upsert: true,
    });

  if (error) throw error;

  return thumbnailPath;
}

// Validate PDF before uploading.
export const validatePdf = validateFile;

// Fetch all documents belonging to the current user.
export async function fetchDocuments() {
  const user = await requireUser();

  const { data, error } = await supabase
    .from("documents")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) throw error;

  return data || [];
}

// Fetch document-folder associations.
export async function fetchDocumentFolders() {
  const user = await requireUser();

  const { data, error } = await supabase
    .from("document_folders")
    .select("document_id, folder_id")
    .eq("user_id", user.id);

  if (error) throw error;

  return data || [];
}

// Upload a PDF and save its metadata.
export async function uploadPdf(file, options = {}) {
  const user = await requireUser();

  await validatePdf(file);

  const documentId = crypto.randomUUID();
  const storagePath = `${user.id}/${documentId}.${extension(file.name)}`;

  const warnings = [];

  let processed = options.processedPdf || null;
  let thumbnailPath = null;

  // Process locally if not already processed.
  if (!processed) {
    try {
      processed = await processPdf(file);
    } catch {
      warnings.push("PDF saved without automatic document processing.");
    }
  }

  // Upload original PDF.
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(storagePath, file, {
      contentType: safeMime(file.name),
      upsert: false,
    });

  if (uploadError) throw uploadError;

  // Upload thumbnail separately.
  if (processed?.thumbnail) {
    try {
      thumbnailPath = await savePdfThumbnail(
        user.id,
        documentId,
        processed.thumbnail,
      );
    } catch {
      warnings.push("PDF uploaded, but thumbnail could not be saved.");
    }
  }

  const payload = {
    id: documentId,
    user_id: user.id,

    title: options.title?.trim() || baseName(file.name),

    original_filename: file.name,
    storage_path: storagePath,
    file_type: safeMime(file.name),
    file_size: file.size,

    category: options.category?.trim() || null,
    subject: options.subject?.trim() || null,

    // AI metadata is optional; manual uploads retain database defaults.
    ...(options.ai_analyzed_at
      ? {
          subcategory: options.subcategory?.trim() || null,
          summary: options.summary?.trim() || null,
          ai_confidence: Number.isFinite(options.ai_confidence)
            ? Math.max(0, Math.min(1, options.ai_confidence))
            : null,
          needs_review: options.needs_review === true,
          ai_analyzed_at: options.ai_analyzed_at,
        }
      : {}),

    tags: Array.isArray(options.tags) ? options.tags : [],

    notes: options.notes?.trim() || null,

    // New PDF processing fields.
    page_count: processed?.pageCount ?? null,
    thumbnail_path: thumbnailPath,
    has_extractable_text: processed?.hasText ?? null,

    processing_status: processed
      ? thumbnailPath
        ? "completed"
        : "partial"
      : "failed",

    processed_at: processed ? new Date().toISOString() : null,
  };

  const { data: document, error: insertError } = await supabase
    .from("documents")
    .insert(payload)
    .select()
    .single();

  if (insertError) {
    const paths = [storagePath];

    if (thumbnailPath) {
      paths.push(thumbnailPath);
    }

    const { error: cleanupError } = await supabase.storage
      .from(BUCKET)
      .remove(paths);

    if (cleanupError) {
      throw new Error(
        "Document metadata could not be saved, and file cleanup failed: " +
          cleanupError.message,
      );
    }

    throw insertError;
  }

  try {
    await indexPdf(document, file);
  } catch {
    warnings.push(
      "PDF saved, but content indexing failed. It can be retried later.",
    );
  }

  // Preserve existing folder assignment functionality.
  const folderIds = [...new Set(options.folderIds || [])];

  if (folderIds.length) {
    const rows = folderIds.map((folder_id) => ({
      document_id: document.id,
      folder_id,
      user_id: user.id,
    }));

    const { error: folderError } = await supabase
      .from("document_folders")
      .insert(rows);

    if (folderError) {
      warnings.push(
        "PDF uploaded, but folder assignment failed: " + folderError.message,
      );
    }
  }

  return {
    document,
    warning: warnings.length ? warnings.join("\n") : null,
  };
}

// Update document metadata.
export async function updateDocument(id, changes) {
  const user = await requireUser();

  // Only allow editable metadata fields.
  const allowedFields = [
    "title",
    "category",
    "subject",
    "tags",
    "notes",
    "is_favorite",
    "subcategory",
    "summary",
    "ai_confidence",
    "needs_review",
    "ai_analyzed_at",
  ];

  const payload = Object.fromEntries(
    Object.entries(changes).filter(([key]) => allowedFields.includes(key)),
  );

  if (!Object.keys(payload).length) {
    throw new Error("No valid changes provided.");
  }

  const { data, error } = await supabase
    .from("documents")
    .update(payload)
    .eq("id", id)
    .eq("user_id", user.id)
    .select()
    .single();

  if (error) throw error;

  return data;
}

// Add or remove document-folder associations.
export async function updateDocumentFolders(documentId, selectedFolderIds) {
  const user = await requireUser();

  const { data: existing, error: fetchError } = await supabase
    .from("document_folders")
    .select("folder_id")
    .eq("document_id", documentId)
    .eq("user_id", user.id);

  if (fetchError) throw fetchError;

  const currentIds = existing.map((row) => row.folder_id);

  const selectedIds = [...new Set(selectedFolderIds)];

  const additions = selectedIds.filter((id) => !currentIds.includes(id));

  const removals = currentIds.filter((id) => !selectedIds.includes(id));

  if (additions.length) {
    const rows = additions.map((folder_id) => ({
      document_id: documentId,
      folder_id,
      user_id: user.id,
    }));

    const { error } = await supabase.from("document_folders").upsert(rows, {
      onConflict: "document_id,folder_id",
      ignoreDuplicates: true,
    });

    if (error) throw error;
  }

  if (removals.length) {
    const { error } = await supabase
      .from("document_folders")
      .delete()
      .eq("document_id", documentId)
      .eq("user_id", user.id)
      .in("folder_id", removals);

    if (error) throw error;
  }
}

// Verify ownership and retrieve the storage path.
async function getOwnedDocument(documentId) {
  const user = await requireUser();

  const { data, error } = await supabase
    .from("documents")
    .select("*")
    .eq("id", documentId)
    .eq("user_id", user.id)
    .single();

  if (error) throw error;

  return data;
}

// Generate a temporary URL for viewing a PDF.
export async function getPdfUrl(documentId) {
  const document = await getOwnedDocument(documentId);

  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(document.storage_path, 300);

  if (error) throw error;

  return data.signedUrl;
}

export async function getPdfThumbnailUrl(documentId) {
  const document = await getOwnedDocument(documentId);

  if (!document.thumbnail_path) {
    return null;
  }

  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(document.thumbnail_path, 300);

  if (error) throw error;

  return data.signedUrl;
}

export async function processExistingPdf(documentId) {
  const document = await getOwnedDocument(documentId);

  // Download the original PDF privately.
  const { data: blob, error: downloadError } = await supabase.storage
    .from(BUCKET)
    .download(document.storage_path);

  if (downloadError) throw downloadError;

  const file = new File([blob], document.original_filename, {
    type: document.file_type,
  });

  // Process inside the browser.
  const processed = await processPdf(file);

  let thumbnailPath = document.thumbnail_path || null;

  if (processed.thumbnail) {
    thumbnailPath = await savePdfThumbnail(
      document.user_id,
      document.id,
      processed.thumbnail,
    );
  }

  const { data, error } = await supabase
    .from("documents")
    .update({
      page_count: processed.pageCount,
      thumbnail_path: thumbnailPath,
      has_extractable_text: processed.hasText,
      processing_status: thumbnailPath ? "completed" : "partial",
      processed_at: new Date().toISOString(),
    })
    .eq("id", document.id)
    .eq("user_id", document.user_id)
    .select()
    .single();

  if (error) {
    // Remove a newly created thumbnail if metadata saving fails.
    if (thumbnailPath && !document.thumbnail_path) {
      await supabase.storage.from(BUCKET).remove([thumbnailPath]);
    }

    throw error;
  }

  return data;
}

// Retrieve an owned PDF for local analysis without modifying storage.
export async function getPdfFile(documentId) {
  const document = await getOwnedDocument(documentId);
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .download(document.storage_path);
  if (error) throw error;
  return new File([data], document.original_filename || "document.pdf", {
    type: document.file_type,
  });
}

// Download the original PDF.
export async function downloadPdf(documentId) {
  const document = await getOwnedDocument(documentId);

  const { data, error } = await supabase.storage
    .from(BUCKET)
    .download(document.storage_path);

  if (error) throw error;

  const url = URL.createObjectURL(data);

  const link = window.document.createElement("a");

  link.href = url;
  link.download = document.original_filename;

  window.document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Remove a PDF from one folder only.
export async function removeDocumentFromFolder(documentId, folderId) {
  const user = await requireUser();

  const { error } = await supabase
    .from("document_folders")
    .delete()
    .eq("document_id", documentId)
    .eq("folder_id", folderId)
    .eq("user_id", user.id);

  if (error) throw error;
}

// Permanently delete a PDF and its metadata.
export async function deleteDocument(documentId) {
  const document = await getOwnedDocument(documentId);

  const paths = [document.storage_path];

  if (document.thumbnail_path) {
    paths.push(document.thumbnail_path);
  }

  const { error: storageError } = await supabase.storage
    .from(BUCKET)
    .remove(paths);

  if (storageError) throw storageError;

  const { error: databaseError } = await supabase
    .from("documents")
    .delete()
    .eq("id", document.id)
    .eq("user_id", document.user_id);

  if (databaseError) {
    throw new Error(
      "PDF files were removed, but metadata cleanup failed. Retry deletion: " +
        databaseError.message,
    );
  }
}

// Format file size for display.
export function formatFileSize(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Replace the file without changing its identity or folder memberships.
export async function replacePdf(id, file, options = {}) {
  const doc = await getOwnedDocument(id);
  await validatePdf(file);
  const processed =
    options.processedPdf ||
    (await processPdf(file).catch(() => ({
      pageCount: null,
      hasText: false,
      thumbnail: null,
    })));
  const version = crypto.randomUUID();
  const path = `${doc.user_id}/${version}.${extension(file.name)}`;
  const uploaded = [];
  let thumbnail = null;
  let saved;
  try {
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(path, file, { contentType: safeMime(file.name), upsert: false });
    if (error) throw error;
    uploaded.push(path);
    if (processed.thumbnail) {
      thumbnail = await savePdfThumbnail(
        doc.user_id,
        version,
        processed.thumbnail,
      );
      uploaded.push(thumbnail);
    }
    const ai = options.ai;
    const payload = {
      storage_path: path,
      original_filename: file.name,
      file_size: file.size,
      file_type: safeMime(file.name),
      page_count: processed.pageCount,
      thumbnail_path: thumbnail,
      has_extractable_text: processed.hasText,
      processing_status: thumbnail ? "completed" : "partial",
      processed_at: new Date().toISOString(),
      ai_analyzed_at: null,
      ai_confidence: null,
      needs_review: true,
      ...(ai
        ? {
            title: ai.title,
            category: ai.category,
            subcategory: ai.subcategory,
            subject: ai.subject,
            tags: ai.tags,
            summary: ai.summary,
            ai_analyzed_at: ai.analyzedAt,
            ai_confidence: ai.confidence,
            needs_review: ai.needsReview,
          }
        : { summary: null }),
    };
    const { data, error: updateError } = await supabase
      .from("documents")
      .update(payload)
      .eq("id", id)
      .eq("user_id", doc.user_id)
      .eq("storage_path", doc.storage_path)
      .select()
      .single();
    if (updateError) throw updateError;
    saved = data;
  } catch (error) {
    // Check the current record before cleanup in case the update response was lost.
    if (uploaded.length) {
      try {
        const current = await getOwnedDocument(id);
        if (current.storage_path === path) saved = current;
        else await supabase.storage.from(BUCKET).remove(uploaded);
      } catch {
        /* Retain staged files if commit status is uncertain. */
      }
    }
    if (!saved) throw error;
  }
  let warning = null;
  try {
    const { error } = await supabase.storage
      .from(BUCKET)
      .remove([doc.storage_path, doc.thumbnail_path].filter(Boolean));
    if (error) throw error;
  } catch {
    warning = "Replacement saved, but old file cleanup failed.";
  }
  try {
    await indexPdf(saved, file);
  } catch {
    warning = [
      warning,
      "Replacement saved, but content indexing failed. It can be retried later.",
    ]
      .filter(Boolean)
      .join("\n");
  }
  return { document: saved, warning };
}

// Rebuild the index for an existing owned PDF.
export async function reindexPdf(documentId) {
  const doc = await getOwnedDocument(documentId);
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .download(doc.storage_path);
  if (error) throw error;
  await indexPdf(
    doc,
    new File([data], doc.original_filename || "document.pdf", {
      type: doc.file_type,
    }),
  );
  return getOwnedDocument(documentId);
}
