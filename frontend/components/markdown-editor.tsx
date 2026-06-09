"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import Underline from "@tiptap/extension-underline";
import { marked } from "marked";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";

const STORAGE_KEY = "tiptap-editor:draft";
const API_BASE = "http://localhost:8000";
const AUTO_SAVE_DELAY_MS = 1500;

type SavedDraft = {
  markdown: string;
  html: string;
  updatedAt: string;
};

function markdownToHtml(markdown: string) {
  return marked.parse(markdown, { breaks: true }) as string;
}

function htmlToMarkdown(html: string) {
  const turndown = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
  });

  turndown.use(gfm);

  turndown.addRule("imageWithAlt", {
    filter: "img",
    replacement: (_, node) => {
      const image = node as HTMLImageElement;
      const src = image.getAttribute("src") ?? "";
      const alt = image.getAttribute("alt") ?? "";

      return `![${alt}](${src})`;
    },
  });

  return turndown.turndown(html).trim();
}

function readFileAsText(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.readAsText(file);
  });
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.readAsDataURL(file);
  });
}

export default function MarkdownEditor() {
  const [isImportOpen, setIsImportOpen] = useState(true);
  const [markdownInput, setMarkdownInput] = useState(
    "# Paste markdown here\n\nStart with markdown text or upload a `.md` file."
  );
  const [statusMessage, setStatusMessage] = useState(
    "Paste markdown to create your draft."
  );
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [downloadedFilename, setDownloadedFilename] = useState("edited-draft.md");
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isRestoringRef = useRef(false);

  // Persist current editor state to server + localStorage (no download)
  const persistDraft = useCallback(async (editorHtml: string) => {
    const markdown = htmlToMarkdown(editorHtml);
    const updatedAt = new Date().toISOString();

    // localStorage
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ markdown, html: editorHtml, updatedAt } satisfies SavedDraft)
    );

    // Server
    try {
      await fetch(`${API_BASE}/api/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markdown, html: editorHtml, updatedAt }),
      });
    } catch (err) {
      console.error("Auto-save to server failed:", err);
    }

    setSavedAt(updatedAt);
  }, []);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit,
      Underline,
      Link.configure({
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
      }),
      Image.configure({
        inline: false,
        allowBase64: true,
      }),
      Placeholder.configure({
        placeholder: "Write, edit, and structure your content here.",
      }),
    ],
    content: markdownToHtml(markdownInput),
    editorProps: {
      attributes: {
        class: "tiptap-editor",
      },
    },
    onUpdate: ({ editor: e }) => {
      // Skip auto-save while we are restoring a draft into the editor
      if (isRestoringRef.current) return;

      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
      autoSaveTimerRef.current = setTimeout(() => {
        const html = e.getHTML();
        persistDraft(html);
        setStatusMessage("Draft auto-saved.");
      }, AUTO_SAVE_DELAY_MS);
    },
  });

  useEffect(() => {
    async function restoreDraft() {
      isRestoringRef.current = true;

      try {
        const response = await fetch(`${API_BASE}/api/draft`);
        if (response.ok) {
          const data = await response.json();
          if (data.html || data.markdown) {
            // Prefer stored HTML (lossless) over re-parsing markdown
            const content = data.html || markdownToHtml(data.markdown);
            editor?.commands.setContent(content);
            setMarkdownInput(data.markdown || "");
            setSavedAt(data.updatedAt);
            setIsImportOpen(false);
            setStatusMessage("Restored draft from server.");
            isRestoringRef.current = false;
            return;
          }
        }
      } catch (err) {
        console.error("Failed to load draft from server, checking localStorage...", err);
      }

      // Fallback to localStorage
      const localDraft = localStorage.getItem(STORAGE_KEY);
      if (localDraft) {
        try {
          const data: SavedDraft = JSON.parse(localDraft);
          if (data.html || data.markdown) {
            const content = data.html || markdownToHtml(data.markdown);
            editor?.commands.setContent(content);
            setMarkdownInput(data.markdown || "");
            setSavedAt(data.updatedAt);
            setIsImportOpen(false);
            setStatusMessage("Restored draft from local storage.");
          }
        } catch (err) {
          console.error("Failed to parse local draft:", err);
        }
      }

      isRestoringRef.current = false;
    }

    if (editor) {
      restoreDraft();
    }
  }, [editor]);

  const toolbarActions = [
    { label: "Bold", onClick: () => editor?.chain().focus().toggleBold().run() },
    { label: "Italic", onClick: () => editor?.chain().focus().toggleItalic().run() },
    { label: "Underline", onClick: () => editor?.chain().focus().toggleUnderline().run() },
    { label: "H1", onClick: () => editor?.chain().focus().toggleHeading({ level: 1 }).run() },
    { label: "H2", onClick: () => editor?.chain().focus().toggleHeading({ level: 2 }).run() },
    { label: "Bullet list", onClick: () => editor?.chain().focus().toggleBulletList().run() },
    { label: "Ordered list", onClick: () => editor?.chain().focus().toggleOrderedList().run() },
    { label: "Blockquote", onClick: () => editor?.chain().focus().toggleBlockquote().run() },
    { label: "Code block", onClick: () => editor?.chain().focus().toggleCodeBlock().run() },
    { label: "Clear", onClick: () => editor?.chain().focus().unsetAllMarks().clearNodes().run() },
  ];

  async function importMarkdown(markdown: string) {
    if (!editor) {
      return;
    }

    editor.commands.setContent(markdownToHtml(markdown));
    setMarkdownInput(markdown);
    setIsImportOpen(false);
    setStatusMessage("Markdown imported into the editor.");
  }

  async function handleMarkdownFile(file: File) {
    const text = await readFileAsText(file);
    await importMarkdown(text);
  }

  async function handleImageFile(file: File) {
    if (!editor) {
      return;
    }

    try {
      setStatusMessage(`Uploading ${file.name} to server...`);
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch(`${API_BASE}/api/upload`, {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        throw new Error("Failed to upload image to server.");
      }

      const data = await response.json();
      editor.chain().focus().setImage({ src: data.url, alt: file.name }).run();
      setStatusMessage(`Uploaded and inserted ${file.name} into the editor.`);
    } catch (error) {
      console.error("Image upload failed, falling back to local base64 preview:", error);
      // Fallback to base64 if backend fails
      const dataUrl = await readFileAsDataUrl(file);
      editor.chain().focus().setImage({ src: dataUrl, alt: file.name }).run();
      setStatusMessage(`Upload failed. Inserted ${file.name} as base64 instead.`);
    }
  }

  async function saveDraft() {
    if (!editor) {
      return;
    }

    const html = editor.getHTML();
    const markdown = htmlToMarkdown(html);
    const updatedAt = new Date().toISOString();
    const filename = `edited-draft-${updatedAt.slice(0, 19).replaceAll(":", "-")}.md`;

    // Persist to server + localStorage
    await persistDraft(html);

    // Trigger download
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;
    link.click();
    window.URL.revokeObjectURL(url);

    setDownloadedFilename(filename);
    setStatusMessage("Draft saved to server and downloaded locally.");
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(251,191,36,0.18),_transparent_35%),linear-gradient(180deg,_#fafafa_0%,_#f4f4f5_100%)] text-zinc-950">
      <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-4 py-6 sm:px-6 lg:px-8">
        <section className="mb-6 rounded-[2rem] border border-zinc-200 bg-white/85 p-5 shadow-[0_18px_80px_rgba(24,24,27,0.08)] backdrop-blur sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <p className="text-sm font-medium uppercase tracking-[0.22em] text-amber-700">
                Markdown to Tiptap workflow
              </p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
                Import markdown, edit visually, add media, then save the draft.
              </h1>
              <p className="mt-3 text-sm leading-7 text-zinc-600 sm:text-base">
                Start from pasted markdown or a file, render it into Tiptap, make
                edits with formatting and images, and export the cleaned markdown
                when you are done.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setIsImportOpen(true)}
                className="rounded-full border border-zinc-300 bg-white px-4 py-2.5 text-sm font-medium text-zinc-900 transition hover:border-zinc-400 hover:bg-zinc-50"
              >
                Import markdown
              </button>
              <label className="cursor-pointer rounded-full bg-zinc-950 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800">
                Add image
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (file) {
                      await handleImageFile(file);
                    }
                    event.target.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                onClick={saveDraft}
                className="rounded-full bg-amber-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400"
              >
                Save draft
              </button>
            </div>
          </div>

          <div className="mt-5 grid gap-3 text-sm text-zinc-600 sm:grid-cols-3">
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3">
              Import from paste or .md file
            </div>
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3">
              Edit headings, lists, links, and images
            </div>
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3">
              Save locally and download markdown
            </div>
          </div>
        </section>

        <section className="grid flex-1 gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
          <aside className="rounded-[2rem] border border-zinc-200 bg-white p-5 shadow-[0_18px_80px_rgba(24,24,27,0.08)]">
            <h2 className="text-sm font-semibold uppercase tracking-[0.2em] text-zinc-500">
              Quick controls
            </h2>

            <div className="mt-4 space-y-3 text-sm">
              <p className="rounded-2xl bg-zinc-50 px-4 py-3 text-zinc-700">{statusMessage}</p>
              <div className="rounded-2xl border border-dashed border-zinc-300 px-4 py-3 text-zinc-600">
                Saved at: {savedAt ? new Date(savedAt).toLocaleString() : "Not saved yet"}
              </div>
              <div className="rounded-2xl border border-zinc-200 px-4 py-3 text-zinc-600">
                Export filename: {downloadedFilename}
              </div>
            </div>

            <div className="mt-5 space-y-2 text-sm text-zinc-600">
              <p className="font-medium text-zinc-900">Supported import flow</p>
              <p>Paste markdown into the modal or upload a markdown file.</p>
              <p>Images are inserted as editable Tiptap nodes from local files.</p>
              <p>Saving downloads markdown and stores a draft in localStorage.</p>
            </div>
          </aside>

          <div className="rounded-[2rem] border border-zinc-200 bg-white p-4 shadow-[0_18px_80px_rgba(24,24,27,0.08)] sm:p-6">
            <div className="flex flex-wrap gap-2 border-b border-zinc-200 pb-4">
              {toolbarActions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  onClick={action.onClick}
                  className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-sm text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-100"
                >
                  {action.label}
                </button>
              ))}
            </div>

            <div className="py-5">
              <EditorContent editor={editor} />
            </div>
          </div>
        </section>
      </main>

      {isImportOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/55 p-4 backdrop-blur-sm">
          <div className="w-full max-w-3xl rounded-[2rem] border border-zinc-200 bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight">Import markdown</h2>
                <p className="mt-1 text-sm text-zinc-600">
                  Paste markdown here or choose a .md file to render into Tiptap.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsImportOpen(false)}
                className="rounded-full border border-zinc-200 px-3 py-1.5 text-sm text-zinc-600 transition hover:bg-zinc-100"
              >
                Close
              </button>
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_220px]">
              <textarea
                value={markdownInput}
                onChange={(event) => setMarkdownInput(event.target.value)}
                className="min-h-[320px] rounded-3xl border border-zinc-200 bg-zinc-50 p-4 font-mono text-sm leading-6 text-zinc-900 outline-none focus:border-zinc-400"
                placeholder="# Paste markdown here"
              />

              <div className="flex flex-col gap-3">
                <label className="cursor-pointer rounded-3xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-6 text-center text-sm text-zinc-700 transition hover:border-zinc-400 hover:bg-zinc-100">
                  <span className="block font-medium text-zinc-900">Choose markdown file</span>
                  <span className="mt-1 block text-xs text-zinc-500">.md, .markdown, text/plain</span>
                  <input
                    type="file"
                    accept=".md,.markdown,text/plain"
                    className="hidden"
                    onChange={async (event) => {
                      const file = event.target.files?.[0];
                      if (file) {
                        await handleMarkdownFile(file);
                      }
                      event.target.value = "";
                    }}
                  />
                </label>

                <button
                  type="button"
                  onClick={async () => {
                    await importMarkdown(markdownInput);
                  }}
                  className="rounded-2xl bg-zinc-950 px-4 py-3 text-sm font-semibold text-white transition hover:bg-zinc-800"
                >
                  Render markdown
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setMarkdownInput("# Paste markdown here\n\nStart with markdown text or upload a `.md` file.")
                  }
                  className="rounded-2xl border border-zinc-200 px-4 py-3 text-sm text-zinc-700 transition hover:bg-zinc-100"
                >
                  Reset example
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}