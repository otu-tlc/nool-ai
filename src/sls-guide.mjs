// ============================================================
// Ontario Tech University | Student Learning Support (SLS)
// Teaching and Learning Centre · Coding and Programming
// ------------------------------------------------------------
// File:        sls-guide.mjs
// Topic:       nool chatbot: SLS general answers
// Description: What the chatbot says about SLS services, from the
//              "nool Chatbot: SLS General Questions Workflow Map" doc.
// Author:      Benjamin D. Fedoruk
// Contact:     Benjamin.Fedoruk@ontariotechu.ca
// Created:     2026-12-16
// License:     SPDX-License-Identifier: MIT  (see LICENSE)
//
// This is a learning resource, not an assignment solution.
// Do not submit it, or adapt it and submit it, as your own work.
// ============================================================
//
// Update this file when the workflow map doc changes. Items marked
// "Needs confirmation" in the doc are left out until SLS approves them.

export const SLS_GUIDE = `
STUDENT LEARNING SUPPORT (SLS) FACTS. Use only these for questions about SLS services. Always call the team "Student Learning Support".
- Cost: all SLS services are free for students.
- Drop-in help (Study Hall): no registration, drop-in. In person in SHA 229 (Shawenjigewining Hall, second floor) unless the schedule says otherwise. Online rooms run by subject: Math, Coding and Programming, physics and engineering, chemistry. Coding help is called "Coding and Programming Study Hall". NEVER state Study Hall hours or days: link the schedule at https://tlc.ontariotechu.ca/student-learning-support/ (Study Hall Schedule).
- One-on-one appointments with a Subject Specialist: book in QuadC at https://ontariotech.quadc.io. Search by subject (e.g. "Math") or course code (e.g. "MATH1010U").
- Workshops: Get Ready workshops (start of term), Catch Up workshops (after midterms), Coding and Programming Primers, Writing Workshop Wednesdays. See dates and register in QuadC.
- Peer Tutoring is a one-on-one with an upper-year student. PASS (Peer Assisted Study Sessions) are course-specific group sessions led by upper-year students. For how to book these, point students to https://tlc.ontariotechu.ca/student-learning-support/ or studentlearning@ontariotechu.ca.
- Writing help: Writing Room (SHA 228), writing appointments, the Ridgeback Academic Toolkit, Writing Workshop Wednesdays.
- Study skills and learning strategies: the Ridgeback Academic Toolkit, appointments with an Academic Development Facilitator, and the nool Study Skills pages.
- Grade incentives: some instructors give bonus marks for attending SLS offerings. Details are in the course syllabus; attendance is tracked through QuadC. Never say whether a specific course has one.
- Locations: Shawenjigewining Hall, second floor (Study Hall SHA 229, Learning Lab SHA 223, Writing Room SHA 228, Peer Tutoring SHA 227). Also Charles Hall in downtown Oshawa.
- Contact: studentlearning@ontariotechu.ca. Official pages: https://tlc.ontariotechu.ca/student-learning-support/ (ignore older "Student Learning Centre" or "Student Life Portal" instructions).
- Not SLS (do not answer, refer): accommodations -> Student Accessibility Services; grades, appeals, registration -> the instructor or the Registrar; technical problems -> IT Services.
`.trim();

// DRAFT: must be approved by SLS / Student Life before public launch (Workflow 12).
export const CRISIS_MESSAGE = `I'm really sorry you're going through this, and I'm glad you said something. You deserve support from a person right now, not a chatbot.

- **If you're in immediate danger, call 911.**
- **Call or text 9-8-8** (Suicide Crisis Helpline), any time, day or night.
- **Good2Talk** (free, confidential support for Ontario post-secondary students): call 1-866-925-5454 or text GOOD2TALKON to 686868.
- Ontario Tech's Student Life team can also connect you with counselling and wellness support.

If you'd like help with your coursework later, I'm here for that too.`;

const CRISIS_RE =
  /\b(kill(ing)? myself|suicid|end (it all|my life)|take my (own )?life|want(ed)? to die|wanna die|hurt(ing)? myself|self[- ]?harm|cutting myself|don'?t want to (live|be alive|exist)|no reason to live|better off dead)\b/i;

export const looksLikeCrisis = (text = "") => CRISIS_RE.test(text);
