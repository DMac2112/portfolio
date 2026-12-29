// About Me, laid out like the era's own "what is this computer?" window: one person and his specs.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useOSStore } from '../../store/osStore';
import type { AppProps } from '../../types';
import './about.css';

const TABS = ['General', 'What I do', 'Toolkit', 'This desktop'];

const SPECS: { label: string; lines: string[] }[] = [
  {
    label: 'System',
    lines: ['Dominik Machowiak', 'Marketing automation developer', `Version ${new Date().getFullYear()}, front-end included`],
  },
  { label: 'Trained at', lines: ['The Open University', 'BSc Computing & IT Software'] },
  { label: 'Certified', lines: ['Salesforce Marketing Cloud Email Specialist'] },
  { label: 'Worked on so far', lines: ['Around 300 email and SMS messages', 'Three client websites and this desktop'] },
];

const WORK = [
  {
    icon: '/os/icons/email.svg',
    title: 'Marketing automation',
    text: 'Email campaigns, segmentation, automation, triggered communication and custom Journey Builder activities in Marketing Cloud. Recently: a custom content centre that keeps email, SMS and push in one place.',
  },
  {
    icon: '/os/icons/code.svg',
    title: 'Front-end',
    text: 'I design and build custom user interfaces that look great and are satisfying to use, on a phone as much as on a big screen.',
  },
  {
    icon: '/os/icons/explorer.svg',
    title: 'Websites',
    text: 'Since 2026 I also build websites and automation for whir.pl.',
  },
  {
    icon: '/os/icons/skills.svg',
    title: 'Learning',
    text: 'What I enjoy most. I can get into a new tool in days, then prove I understand it by building something real with it.',
  },
];

const TOOLKIT = [
  { name: 'Front-end', items: ['HTML', 'CSS', 'JavaScript', 'TypeScript', 'React', 'Vue', 'Sass', 'Redux'] },
  {
    name: 'Marketing automation',
    items: ['AMPscript', 'SQL', 'SSJS', 'Apex', 'Email Studio', 'Journey Builder', 'Data Cloud', 'Sales Cloud', 'Marketing Cloud Intelligence'],
  },
  { name: 'Workshop', items: ['Node', 'GraphQL', 'Git', 'Figma', 'VS Code'] },
];
const TOOLS = TOOLKIT.reduce((n, group) => n + group.items.length, 0);

const ACTIONS = [
  { app: 'resume', label: 'Read my CV' },
  { app: 'my-projects', label: 'See my projects' },
  { app: 'contact', label: 'Contact me' },
];

function Portrait() {
  return (
    <svg className="aboutme__pc" viewBox="0 0 160 156" role="img" aria-label="Dominik, drawn on the screen of an old computer">
      <ellipse cx="80" cy="147" rx="66" ry="7" fill="#000" opacity=".12" />
      <path d="M58 116h44l5 16H53z" fill="#b9b49f" />
      <path d="M40 132h80l8 10H32z" fill="#dedac9" stroke="#8d8973" strokeWidth="1.5" strokeLinejoin="round" />
      <rect x="9" y="7" width="142" height="110" rx="10" fill="#ece9d8" stroke="#8d8973" strokeWidth="1.5" />
      <path d="M12 100h136v7a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8z" fill="#d6d1bd" />
      <rect x="20" y="17" width="120" height="82" rx="5" fill="#5d5a4c" />
      <svg x="23" y="20" width="114" height="76" viewBox="0 0 114 76">
        <rect width="114" height="76" rx="3" fill="#6fa3ec" />
        <path d="M0 58q28-16 57-6t57-4v28H0z" fill="#79b23f" />
        <image href="/os/ui/avatar.svg" x="19" y="0" width="76" height="76" />
        <path d="M0 0h52L16 76H0z" fill="#fff" opacity=".1" />
      </svg>
      <circle cx="136" cy="108" r="3" fill="#4fc13a" stroke="#2c7a1f" />
      <path d="M22 108h26" stroke="#a7a28c" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export default function AboutApp({ props }: AppProps) {
  // "About DominikOS" in the desktop's menu opens this window on its last tab, also when it is already open
  const wanted = (props as { tab?: string } | undefined)?.tab;
  const [tab, setTab] = useState(() => Math.max(0, TABS.indexOf(wanted ?? '')));
  useEffect(() => { if (wanted) setTab(Math.max(0, TABS.indexOf(wanted))); }, [props, wanted]);
  const list = useRef<HTMLMenuElement>(null);

  const onKeys = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (tab + step + TABS.length) % TABS.length;
    setTab(next);
    list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <div className="aboutme">
      <section className="tabs aboutme__tabs">
        <menu role="tablist" aria-label="About Me" ref={list} onKeyDown={onKeys}>
          {TABS.map((name, i) => (
            <button
              key={name}
              type="button"
              role="tab"
              id={`aboutme-tab-${i}`}
              aria-selected={i === tab}
              aria-controls="aboutme-panel"
              tabIndex={i === tab ? 0 : -1}
              onClick={() => setTab(i)}
            >
              {name}
            </button>
          ))}
        </menu>
        <article key={tab} role="tabpanel" id="aboutme-panel" aria-labelledby={`aboutme-tab-${tab}`} tabIndex={0}>
          {tab === 0 && (
            <div className="aboutme__general">
              <Portrait />
              <dl>
                {SPECS.map(({ label, lines }) => (
                  <div key={label}>
                    <dt>{label}:</dt>
                    {lines.map((line) => <dd key={line}>{line}</dd>)}
                  </div>
                ))}
              </dl>
            </div>
          )}
          {tab === 1 && (
            <ul className="aboutme__work">
              {WORK.map(({ icon, title, text }) => (
                <li key={title}>
                  <img src={icon} alt="" />
                  <div>
                    <h2>{title}</h2>
                    <p>{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {tab === 2 && (
            <div className="aboutme__toolkit">
              <div className="aboutme__tree">
                {TOOLKIT.map(({ name, items }) => (
                  <details key={name} open>
                    <summary>{name}</summary>
                    <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
                  </details>
                ))}
              </div>
              <p>{TOOLS} devices found. All of them are working properly.</p>
            </div>
          )}
          {tab === 3 && (
            <div className="aboutme__desktop">
              <img src="/os/ui/start-flag.svg" alt="" />
              <h2>DominikOS</h2>
              <p>My portfolio as an early-2000s desktop. I built it in React and TypeScript, and it runs in your browser.</p>
              <p className="aboutme__legal">
                DominikOS is an original fan homage inspired by early-2000s desktop operating systems. It is not
                affiliated with, endorsed by, or connected to Microsoft Corporation. "Windows" and related marks are
                trademarks of their respective owners.
              </p>
            </div>
          )}
        </article>
      </section>
      <div className="aboutme__actions">
        {ACTIONS.map(({ app, label }) => (
          <button key={app} type="button" onClick={(e) => useOSStore.getState().open(app, { trigger: e.currentTarget })}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
