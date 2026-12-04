import React, { useRef, useState } from "react";
import {
  X,
  UploadCloud,
  FileText,
  Folder,
  ChevronDown,
  Check,
  AlertCircle,
  Trash2,
  Sparkles,
} from "lucide-react";

import { uploadPdf, validatePdf, formatFileSize } from "./documents";

import { mainCategoriesV3, taxonomyV3 } from "./taxonomy";
import { canAnalyze, baseName, extension } from "./fileTypes";
import { analyzeDocument } from "./documentAI";

export default function PdfUpload({
  folders = [],
  initialFolderIds = [],
  onClose,
  onUploaded,
  onCreateFolder,
}) {
  const inputRef = useRef(null);
  const uploadLock = useRef(false);
  const validationLock = useRef(false);
  const analysisLock = useRef(false);
  const [analyzingId, setAnalyzingId] = useState(null);
  const [aiConsent, setAiConsent] = useState({});
  const [autoAI, setAutoAI] = useState(() => {
    try { return localStorage.getItem("reelmind.files.autoAI.v1") === "true"; }
    catch { return false; }
  });
  function changeAutoAI(enabled) {
    setAutoAI(enabled);
    try { localStorage.setItem("reelmind.files.autoAI.v1", String(enabled)); }
    catch { /* Preference remains available for this dialog. */ }
    if (enabled) void analyzeBatch(files.filter(item => !item.ai));
    else setAiConsent({});
  }
  async function analyzeBatch(items) {
    setAiConsent(previous => ({ ...previous, ...Object.fromEntries(items.map(item => [item.id, true])) }));
    for (const item of items.filter(x=>canAnalyze(x.file.name))) await handleAnalyze(item, true, true);
  }
  const analyzing = analyzingId !== null;

  const [files, setFiles] = useState([]);
  const [category, setCategory] = useState("");
  const [subject, setSubject] = useState("");
  const [tags, setTags] = useState("");
  const [notes, setNotes] = useState("");
  const [collapsed, setCollapsed] = useState({});
  const [creating, setCreating] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [parentId, setParentId] = useState("");
  const [folderSaving, setFolderSaving] = useState(false);
  const folderLock = useRef(false);
  const [folderError, setFolderError] = useState("");
  const manualNeeded = files.some(item => !item.ai);
  const suggestedNames = [...new Set(files.flatMap(item => item.ai?.suggestedFolders || []).filter(name => typeof name === "string" && name.trim()))];
  async function createFolder() {
    if (folderLock.current || busy || analyzing || !folderName.trim()) return;
    folderLock.current = true;
    setFolderSaving(true); setFolderError("");
    try {
      const created = await onCreateFolder(folderName, parentId);
      selectFolder(created.id, parentId);
      setCreating(false); setFolderName(""); setParentId("");
    } catch (err) { setFolderError(err.message || "Could not create folder."); }
    finally { folderLock.current = false; setFolderSaving(false); }
  }


  const [folderSelection, setFolderSelection] = useState(() => ({
    ids: [...new Set(initialFolderIds)],
    automaticId: initialFolderIds.length === 1 ? initialFolderIds[0] : null,
  }));
  const selectedFolders = folderSelection.ids;
  const automaticFolderId = folderSelection.automaticId;

  const [dragging, setDragging] = useState(false);
  const [validating, setValidating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState({
    current: 0,
    total: 0,
  });

  function folderPath(folderId) {
    const names = [];
    const visited = new Set();

    let current = folders.find((f) => f.id === folderId);

    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      names.unshift(current.name);

      current = folders.find((f) => f.id === current.parent_id);
    }

    return names.join(" / ");
  }

  async function addFiles(fileList) {
    if (folderLock.current || uploadLock.current || analysisLock.current || validationLock.current || validating) return;

    validationLock.current = true;
    setValidating(true);
    setError("");

    const accepted = [];
    const rejected = [];

    try {
      for (const file of Array.from(fileList || [])) {
        try {
          await validatePdf(file);

          accepted.push({
            id: crypto.randomUUID(),
            file,
            title: baseName(file.name),
          });
        } catch (err) {
          rejected.push(`${file.name}: ${err.message}`);
        }
      }

      const unique = [];
      const seen = [...files];
      for (const item of accepted) {
        if (!seen.some(existing => existing.file.name === item.file.name && existing.file.size === item.file.size && existing.file.lastModified === item.file.lastModified)) {
          unique.push(item); seen.push(item);
        }
      }
      setFiles((previous) => {
        const result = [...previous];

        for (const item of unique) {
          const duplicate = result.some(
            (existing) =>
              existing.file.name === item.file.name &&
              existing.file.size === item.file.size &&
              existing.file.lastModified === item.file.lastModified,
          );

          if (!duplicate) result.push(item);
        }

        return result;
      });

      if (autoAI && unique.length) await analyzeBatch(unique);

      if (rejected.length) {
        setError(previous => [previous, ...rejected].filter(Boolean).join("\n"));
      }
    } finally {
      validationLock.current = false;
      setValidating(false);
    }
  }

  function removeFile(id) {
    if (busy || analysisLock.current) return;

    setFiles((previous) => previous.filter((item) => item.id !== id));
  }

  function updateTitle(id, title) {
    setFiles((previous) =>
      previous.map((item) => (item.id === id ? { ...item, title } : item)),
    );
  }

  function updateDocumentAI(id, changes) {
    setFiles((previous) =>
      previous.map((item) =>
        item.id === id ? { ...item, ai: { ...item.ai, ...changes } } : item,
      ),
    );
  }

  async function handleAnalyze(item, consent = aiConsent[item.id], batch = false) {
    if (
      folderLock.current ||
      analysisLock.current ||
      uploadLock.current ||
      (validating && !batch) ||
      !consent
    )
      return;
    analysisLock.current = true;
    setAnalyzingId(item.id);
    if (!batch) setError("");
    try {
      const { processedPdf, ...ai } = await analyzeDocument(item.file, {
        consent: true,
        processedPdf: item.processedPdf,
      });
      setFiles((previous) =>
        previous.map((current) =>
          current.id === item.id
            ? {
                ...current,
                title: ai.title || current.title,
                processedPdf,
                ai: { ...ai, tags: ai.tags.join(", ") },
              }
            : current,
        ),
      );
      setCollapsed(old => ({...old, [item.id]: true}));
    } catch (err) {
      setError(previous => [batch ? previous : "", `${item.file.name}: ${err.message || "AI analysis failed."}`].filter(Boolean).join("\n"));
    } finally {
      analysisLock.current = false;
      setAnalyzingId(null);
    }
  }

  function removeAISuggestions(id) {
    setFiles((previous) =>
      previous.map((item) =>
        item.id === id
          ? { ...item, ai: null, title: baseName(item.file.name) }
          : item,
      ),
    );
  }

  function subcategoriesFor(name) {
    const entry = taxonomyV3[name];
    return Array.isArray(entry)
      ? entry
      : Array.isArray(entry?.subcategories)
        ? entry.subcategories
        : [];
  }

  // Only replace an implicit parent selection, never an explicit selection.
  function isDescendant(id, ancestorId, newParentId) {
    if (!ancestorId || id === ancestorId) return false;
    const visited = new Set([id]);
    let parent = newParentId !== undefined
      ? newParentId
      : folders.find(f => f.id === id)?.parent_id;
    while (parent && !visited.has(parent)) {
      if (parent === ancestorId) return true;
      visited.add(parent);
      parent = folders.find(f => f.id === parent)?.parent_id;
    }
    return false;
  }

  function selectFolder(id, newParentId) {
    setFolderSelection(previous => {
      if (previous.ids.includes(id)) return previous;
      const replace = isDescendant(id, previous.automaticId, newParentId);
      return {
        ids: [...(replace ? previous.ids.filter(value => value !== previous.automaticId) : previous.ids), id],
        automaticId: replace ? null : previous.automaticId,
      };
    });
  }

  function toggleFolder(id) {
    if (!selectedFolders.includes(id)) {
      selectFolder(id);
      return;
    }
    setFolderSelection(previous => ({
      ids: previous.ids.filter(value => value !== id),
      automaticId: previous.automaticId === id ? null : previous.automaticId,
    }));
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragging(false);

    if (!busy && !validating && !analyzing && !folderSaving) {
      void addFiles(event.dataTransfer.files);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (folderLock.current || uploadLock.current || analysisLock.current || validating || creating) return;

    if (!files.length) {
      setError("Please select at least one file.");
      return;
    }

    if (files.some((item) => !item.title.trim())) {
      setError("Every file must have a title.");
      return;
    }

    uploadLock.current = true;
    setBusy(true);
    setError("");

    const uploaded = [];
    const warnings = [];
    const failures = [];

    const parsedTags = [
      ...new Set(
        tags
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
      ),
    ].slice(0, 20);

    setProgress({
      current: 0,
      total: files.length,
    });

    try {
      for (let index = 0; index < files.length; index++) {
        const item = files[index];

        setProgress({
          current: index + 1,
          total: files.length,
        });

        try {
          const result = await uploadPdf(item.file, {
            title: item.title,
            category: item.ai ? item.ai.category : category,
            subject: item.ai ? item.ai.subject : subject,
            tags: item.ai
              ? [
                  ...new Set(
                    item.ai.tags
                      .split(",")
                      .map((tag) => tag.trim())
                      .filter(Boolean),
                  ),
                ].slice(0, 20)
              : parsedTags,
            processedPdf: item.processedPdf,
            ...(item.ai
              ? {
                  subcategory: item.ai.subcategory,
                  summary: item.ai.summary,
                  ai_confidence: item.ai.confidence,
                  needs_review: item.ai.needsReview,
                  ai_analyzed_at: item.ai.analyzedAt,
                }
              : {}),
            notes,
            folderIds: selectedFolders,
          });

          uploaded.push(result.document);

          // Remove successful uploads from the queue.
          // Failed files remain available for retry.
          setFiles((previous) =>
            previous.filter((value) => value.id !== item.id),
          );

          if (result.warning) {
            warnings.push(`${item.file.name}: ${result.warning}`);
          }
        } catch (err) {
          failures.push(
            `${item.file.name}: ${err.message || "Upload failed."}`,
          );
        }
      }

      if (uploaded.length) {
        try {
          await onUploaded?.(uploaded);
        } catch {
          warnings.push(
            "files were saved, but the library could not refresh. Refresh the page.",
          );
        }
      }

      const messages = [...failures, ...warnings];

      if (messages.length) {
        setError(messages.join("\n"));
      } else {
        onClose?.();
      }
    } finally {
      uploadLock.current = false;
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onClick={() => {
        if (!busy && !validating && !analyzing && !folderSaving) onClose?.();
      }}
    >
      <div
        className="modal save-modal pdf-upload-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdf-upload-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-heading">
          <div>
            <span className="eyebrow">ADD TO YOUR LIBRARY</span>

            <h2 id="pdf-upload-title">Upload file</h2>

            <p className="pdf-upload-description">
              Keep your important documents organized in one place.
            </p>
          </div>

          <button
            type="button"
            className="icon-btn"
            aria-label="Close upload dialog"
            disabled={busy || validating || analyzing || folderSaving}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <label className="pdf-ai-consent" style={{ marginBottom: 16 }}>
            <input type="checkbox" checked={autoAI}
              disabled={busy || validating || analyzing || folderSaving}
              onChange={event => changeAutoAI(event.target.checked)} />
            <span><strong>Automatic AI analysis</strong><br />
              Automatically send up to 12,000 characters of extracted text from selected files to Google Gemini for categorization. This preference is remembered in this browser. Turn off before selecting sensitive files.</span>
          </label>
          <input
            ref={inputRef}
            type="file"
            
            multiple
            hidden
            disabled={busy || validating || analyzing || folderSaving}
            onChange={(event) => {
              void addFiles(event.target.files);
              event.target.value = "";
            }}
          />

          <button
            type="button"
            className={`pdf-dropzone ${dragging ? "dragging" : ""} ${files.length ? "pdf-dropzone-compact" : ""}`}
            disabled={busy || validating || analyzing || folderSaving}
            onClick={() => inputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              if (!busy && !analyzing) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <UploadCloud size={30} />

            <strong>
              {validating ? "Checking files..." : files.length ? "Add more files" : "Choose file files"}
            </strong>

            <span>Drag and drop or click to browse</span>

            <small>All supported files · Maximum 20 MB per file</small>
          </button>

          {files.length > 0 && (
            <div className="pdf-file-list">
              <div className="pdf-file-list-heading">
                {files.length} {files.length === 1 ? "file" : "files"} selected
              </div>

              {files.map((item) => (
                <div key={item.id}>
                  <div className="pdf-file-entry">
                    <div className="pdf-file-icon">
                      <FileText size={23} />
                    </div>

                    <div className="pdf-file-details">
                      <input
                        aria-label="Document title"
                        value={item.title}
                        maxLength={200}
                        disabled={busy || analyzing}
                        onChange={(event) =>
                          updateTitle(item.id, event.target.value)
                        }
                      />

                      <small>
                        {formatFileSize(item.file.size)}
                        {" · " + extension(item.file.name).toUpperCase()}
                      </small>
                    </div>

                    <button
                      type="button"
                      className="icon-btn"
                      title="Remove file"
                      aria-label="Remove file"
                      disabled={busy || analyzing}
                      onClick={() => removeFile(item.id)}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                  <fieldset
                    className="pdf-fields pdf-ai-panel"
                    disabled={busy || validating || analyzing || folderSaving}
                  >
                    <button type="button" className="pdf-ai-heading pdf-ai-toggle" aria-expanded={!collapsed[item.id]} onClick={() => setCollapsed(old => ({...old, [item.id]: !old[item.id]}))}>
                      <Sparkles size={16} /> Smart document analysis
                      {item.ai && <span className="pdf-ai-status"><Check size={12}/> Complete</span>}
                      <ChevronDown size={16} />
                    </button>
                    {!collapsed[item.id] && <>
                    <label className="pdf-ai-consent">
                      <input
                        type="checkbox"
                        checked={!!aiConsent[item.id]}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setAiConsent((previous) => ({
                            ...previous,
                            [item.id]: checked,
                          }));
                          if (checked && !item.ai) {
                            void handleAnalyze(item, true);
                          }
                        }}
                      />

                      <span>
                        Allow up to 12,000 characters of extracted text from
                        this file to be sent to Google Gemini for AI analysis.
                        Avoid sensitive documents. This step is optional.
                      </span>
                    </label>

                    <button
                      type="button"
                      className="secondary pdf-ai-button"
                      disabled={
                        !aiConsent[item.id] || busy || validating || analyzing || folderSaving
                      }
                      onClick={() => void handleAnalyze(item)}
                    >
                      {analyzingId === item.id ? (
                        <span className="pdf-ai-spinner" />
                      ) : (
                        <Sparkles size={16} />
                      )}

                      {analyzingId === item.id
                        ? "Analyzing document..."
                        : item.ai
                          ? "Analyze again"
                          : "Analyze with AI"}
                    </button>

                    {item.ai && (
                      <div className="pdf-ai-results">
                        <div className="pdf-ai-results-header">
                          <strong>AI suggestions</strong>

                          <span className="pdf-ai-status">
                            <Check size={12} />
                            Analysis complete
                          </span>
                        </div>

                        <p
                          className={
                            item.ai.needsReview
                              ? "pdf-ai-review"
                              : "pdf-ai-ready"
                          }
                        >
                          {item.ai.needsReview ? (
                            <AlertCircle size={15} />
                          ) : (
                            <Check size={15} />
                          )}

                          {item.ai.needsReview
                            ? "Please review these suggestions carefully."
                            : "Review and edit the suggestions before saving."}
                        </p>

                        <div className="two-col">
                          <label>
                            Category
                            <select
                              value={item.ai.category}
                              onChange={(event) =>
                                updateDocumentAI(item.id, {
                                  category: event.target.value,
                                  subcategory: "",
                                  needsReview: true,
                                })
                              }
                            >
                              {mainCategoriesV3.map((name) => (
                                <option key={name} value={name}>
                                  {name}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label>
                            Subcategory
                            <select
                              value={item.ai.subcategory}
                              onChange={(event) =>
                                updateDocumentAI(item.id, {
                                  subcategory: event.target.value,
                                })
                              }
                            >
                              <option value="">Select subcategory</option>

                              {subcategoriesFor(item.ai.category).map(
                                (name) => (
                                  <option key={name} value={name}>
                                    {name}
                                  </option>
                                ),
                              )}
                            </select>
                          </label>
                        </div>

                        <label>
                          Subject
                          <input
                            value={item.ai.subject}
                            maxLength={100}
                            onChange={(event) =>
                              updateDocumentAI(item.id, {
                                subject: event.target.value,
                              })
                            }
                          />
                        </label>

                        <label>
                          Tags
                          <input
                            value={item.ai.tags}
                            maxLength={500}
                            onChange={(event) =>
                              updateDocumentAI(item.id, {
                                tags: event.target.value,
                              })
                            }
                          />
                        </label>

                        <label>
                          Summary (based on excerpt)
                          <textarea
                            rows={4}
                            maxLength={500}
                            value={item.ai.summary}
                            onChange={(event) =>
                              updateDocumentAI(item.id, {
                                summary: event.target.value,
                              })
                            }
                          />
                        </label>

                        <button
                          type="button"
                          className="pdf-ai-discard"
                          onClick={() => removeAISuggestions(item.id)}
                        >
                          <X size={14} />
                          Discard AI suggestions
                        </button>
                      </div>
                    )}
                    </>}
                  </fieldset>
                </div>
              ))}
            </div>
          )}

          <fieldset className="pdf-fields" disabled={busy || analyzing || folderSaving}>
            {manualNeeded && <>
            <div className="two-col">
              <label>
                Category
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  <option value="">Select category (optional)</option>

                  {mainCategoriesV3.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Subject
                <input
                  value={subject}
                  maxLength={100}
                  placeholder="e.g. Computer Networks"
                  onChange={(event) => setSubject(event.target.value)}
                />
              </label>
            </div>

            </>}
            <div className="save-folder-field">
              <div className="pdf-folder-heading"><span className="save-folder-label">Save to folders</span><button type="button" className="secondary" onClick={() => {setCreating(!creating); setFolderError("");}}>+ New folder</button></div>
              {suggestedNames.length > 0 && <div className="pdf-ai-folder-suggestions"><strong>Suggested folders</strong><div className="pdf-ai-folder-tags">{suggestedNames.map(name => {
                const matches = folders.filter(f => f.name.trim().toLowerCase() === name.trim().toLowerCase());
                return matches.length ? matches.map(f => <button type="button" key={name+f.id} className="pdf-ai-folder-tag" aria-pressed={selectedFolders.includes(f.id)} onClick={() => toggleFolder(f.id)}>{selectedFolders.includes(f.id) ? <Check size={12}/> : <Folder size={12}/>} {folderPath(f.id)}</button>) : <button type="button" key={name} className="pdf-ai-folder-tag" onClick={() => {setFolderName(name.slice(0,80)); setParentId(""); setCreating(true); setFolderError("");}}>+ {name}</button>;
              })}</div><p>Select an existing folder or prepare a new one.</p></div>}
              {creating && <div className="pdf-inline-folder"><label>Folder name<input value={folderName} maxLength={80} onChange={e => setFolderName(e.target.value)} /></label><label>Parent folder<select value={parentId} onChange={e => setParentId(e.target.value)}><option value="">No parent (root)</option>{folders.map(f => <option key={f.id} value={f.id}>{folderPath(f.id)}</option>)}</select></label><button type="button" className="primary" disabled={folderSaving || !folderName.trim()} onClick={() => void createFolder()}>{folderSaving ? "Creating..." : "Create & select"}</button>{folderError && <p role="alert">{folderError}</p>}</div>}

              {automaticFolderId && (
                <p className="pdf-upload-description">
                  The current folder is selected by default. Choosing its subfolder replaces it. You can select the parent again to save in both.
                </p>
              )}
              <details className="folder-select">
                <summary>
                  {selectedFolders.length
                    ? `${selectedFolders.length} ${selectedFolders.length === 1 ? "folder" : "folders"} selected`
                    : "Choose folders (optional)"}

                  <ChevronDown size={16} />
                </summary>

                <div className="folder-options">
                  {folders.length === 0 && (
                    <p className="helper">
                      No folders yet. You can organize this file later.
                    </p>
                  )}

                  {[...folders]
                    .sort((a, b) =>
                      folderPath(a.id).localeCompare(folderPath(b.id)),
                    )
                    .map((folder) => (
                      <label key={folder.id}>
                        <input
                          type="checkbox"
                          checked={selectedFolders.includes(folder.id)}
                          onChange={() => toggleFolder(folder.id)}
                        />

                        <Folder size={16} />

                        <span>{folderPath(folder.id)}{automaticFolderId === folder.id ? " (default)" : ""}</span>
                      </label>
                    ))}
                </div>
              </details>

              {selectedFolders.length > 0 && (
                <div className="pdf-selected-folders">
                  {selectedFolders.map((id) => (
                    <span className="tag" key={id}>
                      <Check size={12} />
                      {folderPath(id)}{automaticFolderId === id ? " (default)" : ""}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {manualNeeded && <>
            <label>
              Tags (optional)
              <input
                value={tags}
                maxLength={500}
                placeholder="networking, notes, revision"
                onChange={(event) => setTags(event.target.value)}
              />
            </label>

            </>}
            <label>
              Personal notes (optional)
              <textarea
                rows={3}
                value={notes}
                maxLength={5000}
                placeholder="Anything you want to remember..."
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
          </fieldset>

          {(files.length > 1 || files.some((item) => item.ai)) && (
            <p className="pdf-upload-description">
              Folders and notes apply to all selected files. {manualNeeded && "Manual category, subject and tags apply only to files without AI suggestions."}
            </p>
          )}

          {error && (
            <div className="save-feedback pdf-error" role="alert">
              <AlertCircle size={17} />
              <span>{error}</span>
            </div>
          )}

          {busy && (
            <div className="save-progress" role="status">
              <span className="save-spinner" />

              <div>
                <strong>
                  Uploading {progress.current} of {progress.total}
                </strong>

                <small>Saving your documents privately...</small>
              </div>
            </div>
          )}

          <div className="modal-buttons save-sticky-actions">
            <button
              type="button"
              className="secondary"
              disabled={busy || validating || analyzing || folderSaving}
              onClick={onClose}
            >
              Cancel
            </button>

            <button
              type="submit"
              className="primary"
              disabled={busy || validating || analyzing || folderSaving || files.length === 0}
            >
              <UploadCloud size={17} />

              {busy
                ? "Uploading..."
                : files.length > 1
                  ? `Upload ${files.length} files`
                  : "Upload file"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
