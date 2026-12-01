import React, { useEffect, useRef, useState } from "react";
import { api } from "./services/api";
import FindWorkersPage from "./FindWorkersPage";
import PublicAnalytics from "./PublicAnalytics";


const SKILLS = ["Painter", "Mason", "Plumber", "Electrician", "Carpenter", "Helper"];

const SKILL_ALIASES = {
  Mason: [
    "mason", "mistri", "mistry", "mestri", "maystri",
    "maistry", "maistri", "mastri",
    "ಮೇಸ್ತ್ರಿ", "ಮೆಸ್ತ್ರಿ", "ಗಾರೆ ಕೆಲಸಗಾರ",
    "मिस्त्री", "मिस्री", "राजमिस्त्री", "राज मिस्त्री"
  ],

  Painter: [
    "painter", "painting", "painters",
    "ಪೇಂಟರ್", "ಬಣ್ಣದ ಕೆಲಸ", "ಬಣ್ಣಗಾರ",
    "पेंटर", "रंगाई", "रंग करने वाला"
  ],

  Plumber: [
    "plumber", "plumbing",
    "ಪ್ಲಂಬರ್", "ಕೊಳಾಯಿ ಕೆಲಸಗಾರ",
    "प्लंबर", "नलसाज", "पाइप का काम"
  ],

  Electrician: [
    "electrician", "electrical worker",
    "ಎಲೆಕ್ಟ್ರಿಷಿಯನ್", "ವಿದ್ಯುತ್ ಕೆಲಸಗಾರ",
    "इलेक्ट्रीशियन", "बिजली मिस्त्री", "बिजली का काम"
  ],

  Carpenter: [
    "carpenter", "carpentry",
    "ಕಾರ್ಪೆಂಟರ್", "ಬಡಗಿ", "ಮರಗೆಲಸಗಾರ",
    "बढ़ई", "बढई", "कारपेंटर", "लकड़ी का काम"
  ],

  Helper: [
    "helper", "labour", "labor", "assistant",
    "ಸಹಾಯಕ", "ಕೆಲಸದ ಸಹಾಯಕ", "ಕೂಲಿ",
    "हेल्पर", "मजदूर", "मज़दूर", "सहायक", "मजदूरी"
  ]
};

function JobResults({ jobs, loading, error, onApply, onLogin }) {
  function normalizeSpeechText(text) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[.,!?;:'"()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function detectSkillFromSpeech(text) {
  const normalized = normalizeSpeechText(text);

  const aliases = Object.entries(SKILL_ALIASES)
    .flatMap(([skill, words]) =>
      words.map((word) => ({
        skill,
        word: normalizeSpeechText(word)
      }))
    )
    .sort((a, b) => b.word.length - a.word.length);

  const match = aliases.find(({ word }) =>
    normalized.includes(word)
  );

  return match?.skill || "";
}

function detectAreaFromSpeech(text) {
  const patterns = [
    /(?:near|in|around|at)\s+(.+)$/i,
    /(?:के पास|के आसपास|में)\s*(.+)$/u,
    /(?:ನಲ್ಲಿ|ಹತ್ತಿರ|ಸಮೀಪ)\s*(.+)$/u
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);

    if (match?.[1]) {
      return match[1].replace(/[.,!?]+$/, "").trim();
    }
  }

  const kannadaSuffix = text.match(
    /([A-Za-z][A-Za-z\s-]+?)(?:ನಲ್ಲಿ|ಹತ್ತಿರ|ಸಮೀಪ)/u
  );

  return kannadaSuffix?.[1]?.trim() || "";
}
  if (loading) return <p className="sp-state">Loading live jobs from SkillPulse…</p>;
  if (error) return <p className="sp-error" role="alert">{error}</p>;
  if (!jobs.length) return <p className="sp-state">No open jobs match these filters right now. Try another skill or area.</p>;
  return <div className="sp-job-grid">{jobs.map((job) => (
    <article className="sp-job-card" key={job.id}>
      <div className="sp-card-top"><span className="sp-chip">{job.skill || "Daily work"}</span><span>{job.job_date || "Date not specified"}</span></div>
      <h3>{job.title || job.skill || "Labour requirement"}</h3>
      <p>{job.description || "A contractor has posted this work requirement."}</p>
      <p className="sp-location">⌖ {job.area_text || "Location shared in job details"}</p>
      <div className="sp-job-meta"><strong>₹{Number(job.wage || 0).toLocaleString("en-IN")} <small>/ day</small></strong><span>{job.working_hours || "Hours to be confirmed"}</span></div>
      <button className="sp-primary" onClick={() => onApply(job)}>View / Apply</button>
    </article>
  ))}</div>;
}

export default function PublicFeaturePage({ page, onAuth, onSearchJobs }) {
  const [filters, setFilters] = useState({ skill: "", area: "", min_wage: "", date: "" });
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [language, setLanguage] = useState("en-IN");
  const [heardText, setHeardText] = useState("");
  const [voiceStatus, setVoiceStatus] = useState("");
  const recognitionRef = useRef(null);

  async function searchJobs(nextFilters = filters) {
    setLoading(true); setError("");
    try {
      const result = await api.jobs(nextFilters);
      setJobs(result.jobs || []);
    } catch (err) {
      setError(err.message || "Unable to load jobs. Check that the backend is running.");
    } finally { setLoading(false); }
  }

  useEffect(() => {
    if (page === "find-jobs") searchJobs({ skill: "", area: "", min_wage: "", date: "" });
    return () => {
      if (recognitionRef.current) recognitionRef.current.stop();
    };
  }, [page]);

  function parseVoiceQuery(text) {
  const skill = detectSkillFromSpeech(text);
  const area = detectAreaFromSpeech(text);

  return {
    ...filters,
    skill: skill || filters.skill,
    area: area || filters.area
  };
}

  function startVoiceSearch() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceStatus("Voice recognition is not supported in this browser. Please use the text search below.");
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = language;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;
    setVoiceStatus("Listening… Please say a skill and optionally an area.");
    recognition.onresult = async (event) => {
  const transcript =
    event.results?.[0]?.[0]?.transcript || "";

  if (!transcript.trim()) {
    setVoiceStatus("I couldn't understand that. Please try again.");
    return;
  }

  setHeardText(transcript);

  const parsed = parseVoiceQuery(transcript);

  setFilters(parsed);

  setVoiceStatus(
    `Recognised: "${transcript}". Searching matching jobs...`
  );

  await searchJobs(parsed);

  setVoiceStatus(
    "Voice search completed. Check the matching jobs below."
  );
};
    recognition.onerror = (event) => setVoiceStatus(`Voice input error: ${event.error}. You can use typed search instead.`);
    recognition.onend = () => recognitionRef.current = null;
    recognition.start();
  }

  function stopVoiceSearch() {
    recognitionRef.current?.stop();
    setVoiceStatus("Voice input stopped.");
  }

  if (page === "analytics") {
    return <PublicAnalytics />;
  }

  if (page === "find-jobs") return (
    <section className="sp-page">
      <div className="sp-page-heading"><span className="sp-eyebrow">LIVE OPPORTUNITIES</span><h1>Find your next <em>job.</em></h1><p>Search real open requirements posted by SkillPulse contractors.</p></div>
      <form className="sp-filter-panel" onSubmit={(e) => { e.preventDefault(); searchJobs(); }}>
        <label>Skill<select value={filters.skill} onChange={(e) => setFilters({ ...filters, skill: e.target.value })}><option value="">All skills</option>{SKILLS.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label>Area<input value={filters.area} onChange={(e) => setFilters({ ...filters, area: e.target.value })} placeholder="e.g. KR Puram" /></label>
        <label>Minimum daily wage<input type="number" min="0" value={filters.min_wage} onChange={(e) => setFilters({ ...filters, min_wage: e.target.value })} placeholder="₹" /></label>
        <label>Job date<input type="date" value={filters.date} onChange={(e) => setFilters({ ...filters, date: e.target.value })} /></label>
        <button className="sp-primary" type="submit">Search jobs</button>
      </form>
      <JobResults jobs={jobs} loading={loading} error={error} onApply={() => onAuth("login")} />
      <p className="sp-note">Applying requires a worker account and sign-in. Eligibility is checked by the existing SkillPulse backend.</p>
    </section>
  );

  if (page === "find-workers") {
  return <FindWorkersPage onAuth={onAuth} />;
}

  if (page === "how-it-works") return (
    <section className="sp-page">
      <div className="sp-page-heading"><span className="sp-eyebrow">A CLEARER WAY TO HIRE</span><h1>How SkillPulse <em>works.</em></h1><p>From a labour requirement to a suitable next-day match.</p></div>
      <div className="sp-process-list">
        <article><span>01</span><div><h2>Contractor posts a job</h2><p>The contractor enters the required skill, work location, date, daily wage, working hours and number of workers.</p></div></article>
        <article><span>02</span><div><h2>SkillPulse checks eligibility</h2><p>Workers are filtered against hard requirements such as skill and availability. Location and other configured factors contribute to ranking.</p></div></article>
        <article><span>03</span><div><h2>Workers receive opportunities</h2><p>Workers can review recommended jobs and apply through their authenticated account.</p></div></article>
        <article><span>04</span><div><h2>Contractor manages the match</h2><p>Contractors review recommendations and applications, select workers and manage job progress.</p></div></article>
        <article><span>05</span><div><h2>Feedback improves transparency</h2><p>After work is completed, ratings and work history contribute to the platform's reliability information.</p></div></article>
      </div>
    </section>
  );

  if (page === "ai-voice-assistant") return (
    <section className="sp-page">
      <div className="sp-page-heading"><span className="sp-eyebrow">VOICE-ENABLED JOB SEARCH</span><h1>Speak. Search. <em>Find work.</em></h1><p>Use your voice or type a request to find open SkillPulse jobs.</p></div>
      <div className="sp-voice-panel">
        <label>Recognition language<select value={language} onChange={(e) => setLanguage(e.target.value)}><option value="en-IN">English (India)</option><option value="hi-IN">Hindi</option><option value="kn-IN">Kannada</option></select></label>
        <div className="sp-voice-actions"><button className="sp-primary" onClick={startVoiceSearch}>🎙 Start voice search</button><button className="sp-secondary" onClick={stopVoiceSearch}>Stop listening</button></div>
        <p className="sp-voice-status" aria-live="polite">{voiceStatus || "Example: “Painter jobs near KR Puram”."}</p>
        {heardText && <p><strong>Recognized:</strong> {heardText}</p>}
        <form className="sp-filter-panel sp-voice-filters" onSubmit={(e) => { e.preventDefault(); searchJobs(); }}>
          <label>Skill<select value={filters.skill} onChange={(e) => setFilters({ ...filters, skill: e.target.value })}><option value="">All skills</option>{SKILLS.map((s) => <option key={s}>{s}</option>)}</select></label>
          <label>Area<input value={filters.area} onChange={(e) => setFilters({ ...filters, area: e.target.value })} placeholder="Enter area" /></label>
          <button className="sp-primary" type="submit">Search live jobs</button>
        </form>
      </div>
      <JobResults jobs={jobs} loading={loading} error={error} onApply={() => onAuth("login")} />
      <p className="sp-note">Voice recognition depends on browser support and microphone permission. This module performs voice-enabled search; it is not a generative conversational voice agent.</p>
    </section>
  );

  return null;
}
