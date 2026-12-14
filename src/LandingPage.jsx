import React from "react";
import {
  Bookmark,
  Sparkles,
  FolderTree,
  FileText,
  Smartphone,
  ShieldCheck,
  ArrowRight,
  Search,
} from "lucide-react";
import "./landing.css";

const features = [
  {
    icon: Bookmark,
    title: "Save what matters",
    description: "Keep Instagram reels and YouTube videos in one place.",
  },
  {
    icon: Sparkles,
    title: "AI-powered organization",
    description: "Automatically suggest categories, titles and relevant tags.",
  },
  {
    icon: FileText,
    title: "Your document library",
    description: "Upload, organize and preview PDFs and other documents.",
  },
  {
    icon: FolderTree,
    title: "Organize your way",
    description: "Create folders and subfolders for your personal collection.",
  },
  {
    icon: Smartphone,
    title: "Save on the go",
    description: "Share supported links directly from your Android device.",
  },
  {
    icon: ShieldCheck,
    title: "Private by default",
    description: "Your personal library is protected by account authentication.",
  },
];

export default function LandingPage({ onSignIn, onSignUp }) {
  return (
    <div className="rm-landing">
      <header className="rm-nav">
        <a className="rm-logo" href="/">
          <Bookmark size={24} />
          reelmind.
        </a>

        <nav>
          <a href="#features">Features</a>
          <button onClick={onSignIn}>Sign in</button>
        </nav>
      </header>

      <main>
        <section className="rm-hero">
          <span className="rm-eyebrow">
            YOUR PERSONAL DIGITAL LIBRARY
          </span>

          <h1>
            Save everything.
            <br />
            <span>Find anything.</span>
          </h1>

          <p>
            Save Instagram reels, YouTube videos and documents
            in one intelligent library. Spend less time searching
            and more time using what you've saved.
          </p>

          <button className="rm-primary" onClick={onSignUp}>
            Get started <ArrowRight size={19} />
          </button>

          <small>Less scrolling. More remembering.</small>
        </section>

        <section id="features" className="rm-features">
          <span className="rm-eyebrow">BUILT FOR CURIOUS MINDS</span>
          <h2>Everything worth keeping, together.</h2>

          <div className="rm-feature-grid">
            {features.map(({ icon: Icon, title, description }) => (
              <article className="rm-feature" key={title}>
                <Icon size={26} />
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="rm-cta">
          <Search size={32} />
          <h2>Stop losing what you save.</h2>
          <p>Build your own organized digital library.</p>

          <button className="rm-primary" onClick={onSignUp}>
            Create your account <ArrowRight size={19} />
          </button>
        </section>
      </main>

      <footer className="rm-footer">
        <span>ReelMind — Keep what matters.</span>
        <span>© {new Date().getFullYear()} ReelMind</span>
      </footer>
    </div>
  );
}