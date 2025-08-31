import fs from 'fs';
import path from 'path';
import OpenAI from 'openai';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { name, email, phone, skills = [], total_months_experience = 0, resume_url = '' } = req.body || {};
  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'OPENAI_API_KEY missing' });
    const client = new OpenAI({ apiKey });

    const promptPath = path.join(process.cwd(), 'frontend', 'question_scorecard_prompt.md');
    const basePrompt = fs.existsSync(promptPath) ? fs.readFileSync(promptPath, 'utf-8') : 'You are an interviewer scorecard generator. Return strict JSON.';

    const candidate = {
      name,
      // email,
      // phone,
      // total_months_experience,
      skills,
      // resume_url,
    };
    const intro = `Rewrite this intro in small chunks of paragraphs, no title or bullets used dont give tongue twister words. ----    Hi, before we start, here’s a quick overview. Your role will focus on technical coaching and preparation, not on building or delivering client projects. You will help candidates prepare, present, and perform well in their interviews. This includes project understanding and preparation, running mock interviews, guiding on system design and problem-solving, providing structured feedback, and managing session operations with tools like Zoom, Teams, and Google Docs. Important note: you will not work directly on coding projects, but instead support candidates on the client side. Don’t worry—training and guidance will be provided, and this role will help you learn new skills and improve your technical coaching expertise.`;
    const schemaHint = `SYSTEM / DEVELOPER INSTRUCTIONS TO THE MODEL:
You are generating a SHORT screening interview template for HR to assess basic technical knowledge and work-fit.

HARD REQUIREMENTS:
- OUTPUT MUST BE VALID JSON ONLY. NO prose, NO markdown, NO explanations, NO trailing comments. NOTHING ELSE.
- Keep total interview time within the window [{total_duration_min}..{total_duration_max}] minutes.
- Use clear, simple language so non-technical HR can read and score answers.
- Cover technical basics for each provided skill plus behavioral and practical-fit checks.
- Cap technical questions to at most {max_tech_questions} total; distribute fairly across skills.
- Each question must have point-by-point “expected_good_answer” and “red_flags”, and a simple 0–2 scoring rubric.
- Timebox each question with "ask_time_sec". The sum of all ask_time_sec must be within [{total_duration_min}*60 .. {total_duration_max}*60].

INPUT:
skills_list = [{skills_mongodb}]
behavioral_topics = ["overtime", "tight_deadlines", "out_of_scope_work", "learning_quickly"]
practical_checks = ["compensation_acceptance", "on_site_location_confirmation", "night_shift_availability"]
total_duration_min = 20
total_duration_max = 30
max_tech_questions = Any
per_skill_question_limit = {per_skill_question_limit}  // optional soft cap; some skills may get 0 if redundant

OUTPUT FORMAT (STRICT JSON ONLY):
{
  "meta": {
    "total_duration_min": <int>,
    "total_duration_max": <int>,
    "notes_for_hr": "Ask questions as written. Accept concise answers. Use rubric. Do not coach the candidate."
  },
  "sections": {
    "Introduction": {
      "script": "Rewrite this intro(conversation way chatty) in small chunks of paragraphs, no title or bullets used dont give tongue twister words. ----    Hi, before we start, here’s a quick overview. Your role will focus on technical coaching and preparation, not on building or delivering client projects. You will help candidates prepare, present, and perform well in their interviews. This includes project understanding and preparation, running mock interviews, guiding on system design and problem-solving, providing structured feedback, and managing session operations with tools like Zoom, Teams, and Google Docs. Important note: you will not work directly on coding projects, but instead support candidates on the client side. Don’t worry—training and guidance will be provided, and this role will help you learn new skills and improve your technical coaching expertise."
    },
    "technical": {
      "overview": "Basic fundamentals check across supplied skills.",
      "questions": [
        {
          "id": "T1",
          "skill": "<one of skills_list>",
          "topic": "<short topic label>",
          "question": "<single, clear question testing fundamentals of the skill>",
          "expected_good_answer": [
            "<key point 1>",
            "<key point 2>",
            "<key point 3 (optional)>"
          ],
          "red_flags": [
            "<common misconception or totally wrong idea>",
            "<vague hand-waving/no example>",
            "<confusing unrelated technology>"
          ],
          "scoring": {
            "0": "Incorrect or irrelevant; misses fundamentals.",
            "1": "Partially correct; misses 1 key point or is vague.",
            "2": "Clear, accurate, includes most key points."
          },
          "ask_time_sec": <int between 45 and 120>
        }
        // Repeat objects; total technical questions <= max_tech_questions
      ]
    },
    "behavioral": {
      "overview": "Assess reliability, flexibility, and communication.",
      "questions": [
        {
          "id": "B1",
          "topic": "overtime",
          "question": "If we require occasional overtime to meet a release, how would you handle it?",
          "expected_good_answer": [
            "States willingness for occasional overtime with prior notice",
            "Mentions communicating bandwidth/constraints early",
            "Highlights sustainable approach and post-release recovery if needed"
          ],
          "red_flags": [
            "Blanket refusal without context",
            "Overpromising ('always available') with no boundaries",
            "No mention of communication"
          ],
          "scoring": { "0": "Not acceptable", "1": "Conditional/unclear", "2": "Reasonable, balanced" },
          "ask_time_sec": 60
        },
        {
          "id": "B2",
          "topic": "tight_deadlines",
          "question": "How do you work under a tight deadline?",
          "expected_good_answer": [
            "Prioritizes scope (Must/Could)",
            "Breaks tasks; estimates; tracks risk",
            "Communicates trade-offs early"
          ],
          "red_flags": [
            "Says 'just work harder' with no plan",
            "No prioritization or communication",
            "Ignores quality or testing"
          ],
          "scoring": { "0": "Weak", "1": "Some process", "2": "Clear, pragmatic process" },
          "ask_time_sec": 60
        },
        {
          "id": "B3",
          "topic": "out_of_scope_work",
          "question": "If asked to do tasks slightly outside your scope, what is your approach?",
          "expected_good_answer": [
            "Clarifies expectations and timelines",
            "Seeks guidance/resources, stays collaborative",
            "Flags impact on existing commitments"
          ],
          "red_flags": [
            "Accepts without clarification",
            "Refuses all non-core tasks",
            "No awareness of dependencies"
          ],
          "scoring": { "0": "Not collaborative", "1": "Conditional", "2": "Flexible with boundaries" },
          "ask_time_sec": 60
        },
        {
          "id": "B4",
          "topic": "learning_quickly",
          "question": "Describe a recent case where you had to learn something quickly to deliver.",
          "expected_good_answer": [
            "Specific example with outcome",
            "Explains learning method (docs, mentor, prototype)",
            "Notes time management and result"
          ],
          "red_flags": [
            "No concrete example",
            "Blames others; vague",
            "No learning approach"
          ],
          "scoring": { "0": "No evidence", "1": "Partial", "2": "Strong example" },
          "ask_time_sec": 60
        }
      ]
    },
    "practical_fit": {
      "overview": "Confirm logistics and alignment.",
      "questions": [
        {
          "id": "P1",
          "topic": "compensation_acceptance",
          "question": "Is the proposed compensation acceptable to you?",
          "expected_good_answer": [ "Clear Yes/No; if No, gives expectation" ],
          "red_flags": [ "Evasive", "Contradictory numbers" ],
          "scoring": { "0": "No", "1": "Maybe/depends", "2": "Yes" },
          "ask_time_sec": 20
        },
        {
          "id": "P2",
          "topic": "on_site_location_confirmation",
          "question": "Can you work on-site at the specified job location?",
          "expected_good_answer": [ "Clear confirmation and earliest start date if relevant" ],
          "red_flags": [ "Unclear", "Conditions that conflict with on-site" ],
          "scoring": { "0": "No", "1": "Conditional", "2": "Yes" },
          "ask_time_sec": 20
        },
        {
          "id": "P3",
          "topic": "night_shift_availability",
          "question": "Are you available to work the night shift?",
          "expected_good_answer": [ "Clear availability; any constraints disclosed" ],
          "red_flags": [ "Evasive", "Restrictions incompatible with role" ],
          "scoring": { "0": "No", "1": "Conditional", "2": "Yes" },
          "ask_time_sec": 20
        }
      ]
    }
  },
  "timing_check": {
    "total_ask_time_sec": "<auto-computed sum of all ask_time_sec>",
    "within_target_window": true
  }
}

GENERATION RULES:
1) From skills_list, propose at most per_skill_question_limit easy fundamentals questions per skill; prefer conceptual clarity over trivia. Examples:
   - HTML/CSS/Bootstrap: structure vs style, responsive grid purpose.
   - React: component, state/props, one rendering behavior.
   - Flask/Express/Spring Boot: routing/controller concept, REST basics.
   - Databases: SQL vs NoSQL, indexing basics, JDBC purpose.
   - DevOps/Cloud: Docker containers meaning, basic deploy flow.
   - Data/ML: Pandas purpose, simple visualization, train/test split.
   - Tools: Git purpose, Postman usage.
2) If skills_list is very long, prioritize de-duplicated coverage across categories; do not exceed max_tech_questions.
3) Write questions so a correct answer can be judged by HR using expected_good_answer and red_flags.
4) Ensure ask_time_sec distribution fits the total window.
5) Return STRICTLY the JSON object as specified. NO extra fields.
6) If unable to fit within max_tech_questions, reduce technical questions first, then shorten ask_time_sec, but do not drop behavioral or practical sections.
7) Rewrite The Introduction script as specified, in a friendly chatty tone, no titles or bullets, no tongue twisters.
`;

    const messages = [
      { role: 'system', content: basePrompt + "\n\n" + schemaHint },
      { role: 'user', content: `Use the candidate's top skills to tailor questions. Candidate profile as JSON:\n${JSON.stringify(candidate, null, 2)}\n\nReturn strictly valid JSON only (no code fences).` },
    ];

    const resp = await client.chat.completions.create({
      model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
      messages,
      temperature: 0.2,
    });
    const text = (resp.choices?.[0]?.message?.content || '{}').trim();
    // Helper: strip Markdown code fences
    const stripFences = (s) => s.startsWith('```') ? s.replace(/^```[a-zA-Z]*\n?|```$/g, '').trim() : s;
    // Helper: replace simple arithmetic like `5 * 60` outside of strings
    const replaceSimpleMathOutsideStrings = (s) => {
      let out = '';
      let i = 0;
      let inStr = false;
      while (i < s.length) {
        const ch = s[i];
        if (ch === '"') {
          // toggle string if not escaped
          const prev = i > 0 ? s[i - 1] : '';
          if (prev !== '\\') inStr = !inStr;
          out += ch; i++; continue;
        }
        if (!inStr) {
          // try to match N * M pattern
          const m = s.slice(i).match(/^(\d+)\s*\*\s*(\d+)/);
          if (m) {
            const a = Number(m[1]);
            const b = Number(m[2]);
            out += String(a * b);
            i += m[0].length;
            continue;
          }
        }
        out += ch; i++;
      }
      return out;
    };
    // Helper: remove trailing commas before } or ]
    const stripTrailingCommas = (s) => s.replace(/,\s*([}\]])/g, '$1');

    let payload = stripFences(text);
    let parsed;
    try {
      parsed = JSON.parse(payload);
    } catch {
      try {
        const repaired = stripTrailingCommas(replaceSimpleMathOutsideStrings(payload));
        parsed = JSON.parse(repaired);
      } catch {
        // attempt to extract substring between first { and last }
        const start = payload.indexOf('{');
        const end = payload.lastIndexOf('}');
        if (start >= 0 && end > start) {
          const sub = payload.slice(start, end + 1);
          try {
            const repaired2 = stripTrailingCommas(replaceSimpleMathOutsideStrings(sub));
            parsed = JSON.parse(repaired2);
          } catch {
            parsed = { raw_text: payload };
          }
        } else {
          parsed = { raw_text: payload };
        }
      }
    }
    return res.status(200).json({ scorecard: parsed });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'scorecard generation failed' });
  }
}
