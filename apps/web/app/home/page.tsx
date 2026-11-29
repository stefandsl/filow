"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { t } from "@filow/core";
import { Wordmark } from "@filow/ui";
import { Icon } from "@/components/icons";
import { useUiLang } from "@/components/LangSwitch";
import { anchorOf, openOkFilow } from "@/lib/buddy/openAsk";
import { openWhiteboard } from "@/lib/whiteboard/open";
import { entries, type HomeEntry } from "./entries";
import "./home.css";

export default function Home() {
  const [hydrated, setHydrated] = useState(false);
  const [lang] = useUiLang();
  const [pinned, setPinned] = useState<HomeEntry>(entries[0]);
  const [preview, setPreview] = useState<HomeEntry | null>(null);
  const [failed, setFailed] = useState<HomeEntry | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const current = preview ?? pinned;
  const name = t(`home.${current.id}.name`, lang);
  const action = t(`home.${current.id}.action`, lang);
  const promise = t(current.promise, lang);
  const steps = (["step1", "step2", "step3"] as const).map(step => t(`home.${current.id}.${step}`, lang));
  const command = current.destination === "openOkFilow" || current.destination === "openWhiteboard";

  useEffect(() => {
    setHydrated(true);
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        clearTimeout(timer.current);
        setPreview(null);
      }
    };
    window.addEventListener("keydown", dismiss);
    const returning = sessionStorage.getItem("home:return");
    sessionStorage.removeItem("home:return");
    const entry = entries.find(item => item.id === returning);
    if (entry) {
      setPinned(entry);
      document.querySelector<HTMLButtonElement>(`[data-home-entry="${entry.id}"]`)?.focus();
    }
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("keydown", dismiss);
    };
  }, []);

  function row(entry: HomeEntry) {
    const selected = entry === current;
    return <button key={entry.id} type="button" data-home-entry={entry.id} aria-current={entry === pinned ? "true" : undefined} data-preview={selected}
      aria-controls="home-guide" aria-describedby={selected ? "home-steps" : undefined}
      onPointerEnter={event => {
        clearTimeout(timer.current);
        if (event.pointerType !== "touch") timer.current = setTimeout(() => setPreview(entry), 200);
      }}
      onPointerLeave={() => clearTimeout(timer.current)}
      onMouseDown={event => { if (event.button === 0) event.preventDefault(); }}
      onFocus={() => { clearTimeout(timer.current); setPreview(entry); }}
      onClick={() => {
        clearTimeout(timer.current);
        flushSync(() => { setPinned(entry); setPreview(null); });
        heading.current?.focus();
      }}>
      <Icon name={entry.icon} /><span>{t(`home.${entry.id}.name`, lang)}</span>
    </button>;
  }

  function remember() {
    sessionStorage.setItem("home:return", current.id);
  }

  async function openNative(trigger: HTMLAnchorElement) {
    setFailed(null);
    const result = current.destination === "openOkFilow"
      ? await openOkFilow(anchorOf(trigger), undefined, url => { remember(); window.location.assign(url); })
      : await openWhiteboard();
    if (result === "unavailable") setFailed(current);
  }

  return <main className="home-hub" data-hydrated={hydrated || undefined}>
    <div className="home-columns" onPointerLeave={event => {
      clearTimeout(timer.current);
      if (!event.currentTarget.contains(document.activeElement)) setPreview(null);
    }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(":hover")) setPreview(null);
    }}>
      <section className="home-rail">
        <Wordmark height={52} />
        <h1>{t("app.tagline", lang)}</h1>
        <nav aria-label={t("home.title", lang)}>
          <div>{entries.slice(0, 7).map(row)}</div>
          <div className="home-utilities">{entries.slice(7).map(row)}</div>
        </nav>
      </section>
      <article id="home-guide" aria-labelledby="home-name">
        <div className="home-art" aria-hidden="true"><div className="home-sheet">
          <div className="home-sheet-title"><Icon name={current.icon} />{name}</div>
          <div className="home-lines">{steps.map((step, index) => <i key={index}>{step}</i>)}</div>
        </div></div>
        <div className="home-detail">
          <h2 id="home-name" tabIndex={-1} ref={heading}>{name}</h2>
          <p>{promise}</p>
          <strong>{t("home.how", lang)}</strong>
          <ol id="home-steps">{steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
          {/* Keep the focused node when Escape changes a desktop command back to a route link. */}
          <a className="home-open" href={command ? undefined : current.destination}
            role={command ? "button" : undefined} tabIndex={0}
            onKeyDown={event => {
              if (!command || (event.key !== "Enter" && event.key !== " ")) return;
              event.preventDefault();
              if (event.key === "Enter" && !event.repeat) event.currentTarget.click();
            }}
            onKeyUp={event => {
              if (command && event.key === " ") {
                event.preventDefault();
                event.currentTarget.click();
              }
            }}
            onClick={event => { if (command) void openNative(event.currentTarget); else remember(); }}>
            {action}
          </a>
          <p role="status">{failed === current ? t("home.unavailable", lang) : ""}</p>
        </div>
      </article>
    </div>
  </main>;
}
