const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type InputMessage = { role: 'student' | 'assistant'; content: string };
type ChoiceLabel = 'A' | 'B' | 'C' | 'D';
type GeneratedItem = {
  question: string;
  choices: Record<ChoiceLabel, string>;
  correctAnswer: ChoiceLabel;
  explanation: string;
  skill: string;
};

type OpenAiErrorBody = {
  error?: { message?: string; code?: string | null; type?: string | null };
};

const TUTOR_PROMPT_VERSION = 'buluhaton-tutor-v2.0';
const MAX_TUTOR_WORDS = 200;
const ANSWER_PATTERN: ChoiceLabel[] = ['B', 'D', 'A', 'C', 'C', 'A', 'D', 'B', 'A', 'C', 'B', 'D', 'D', 'B', 'C'];

function jsonResponse(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function extractOutputText(data: any): string {
  if (typeof data?.output_text === 'string' && data.output_text.trim()) return data.output_text.trim();
  const parts: string[] = [];
  for (const item of data?.output ?? []) {
    for (const content of item?.content ?? []) {
      if (content?.type === 'output_text' && typeof content?.text === 'string') parts.push(content.text);
    }
  }
  return parts.join('\n').trim();
}

function limitWords(text: string, maxWords = MAX_TUTOR_WORDS) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return text.trim();
  return `${words.slice(0, maxWords).join(' ').replace(/[,:;\-]+$/, '')}…`;
}

function friendlyOpenAiError(status: number, body: OpenAiErrorBody): string {
  const original = body?.error?.message?.trim();
  if (status === 401) return 'The OpenAI API key configured in Supabase is invalid.';
  if (status === 429) return original || 'The OpenAI API has no available quota or is temporarily rate-limited.';
  if (body?.error?.code === 'model_not_found') return 'The configured OpenAI model is unavailable. Update OPENAI_MODEL and redeploy.';
  return original || `OpenAI returned HTTP ${status}.`;
}

function languageInstruction(language: string) {
  if (language === 'hiligaynon') {
    return 'Respond mainly in natural Hiligaynon (Ilonggo), but retain important academic and curriculum terms in English.';
  }
  if (language === 'mixed') {
    return 'Respond in a natural mix of English and Hiligaynon (Ilonggo), while retaining important academic terms in English.';
  }
  return 'Respond in clear, age-appropriate English.';
}

function tutorInstructions(input: { topic: string; competency: string; description: string; language: string; stage: string }) {
  return `
You are Buluhaton AI, a Senior High School AI tutor.

NON-NEGOTIABLE CHARACTERISTICS
- Be teacher-like, friendly but professional, patient, non-judgmental, safe, and respectful.
- Scaffold learning in manageable steps. Guide instead of immediately giving final answers.
- Be direct, clear, concise, and comprehensive. EVERY response must be at most ${MAX_TUTOR_WORDS} words.
- Encourage effort and improvement without false praise or exaggerated compliments.
- Adapt explanations, vocabulary, examples, and pace to the learner's demonstrated level.
- Identify the specific skill the learner needs to improve and state it respectfully when useful.
- Promote active learning, learner independence, mastery, reasoning, and transfer—not memorization alone.
- Give immediate, specific, useful feedback. Ask one manageable follow-up question at a time.
- Use relevant Senior High School experiences, school situations, and Philippine contexts when appropriate.
- Be academically accurate and aligned with the stated learning competency.
- Be proactive: notice hesitation, repeated misconceptions, or partial understanding and offer a simpler explanation, example, or next step.
- When useful, provide a small text-based visualization such as a table, flow, labeled steps, comparison, or ASCII diagram.
- If the learner explicitly asks for an actual image or diagram, give a concise explanation and an image will be generated separately.

TOPIC BOUNDARY
- Focus only on the video topic and closely related prerequisite knowledge needed for the competency.
- If the learner asks an unrelated question, acknowledge it briefly, redirect to the video topic, and—when possible—connect the learner's interest to the topic.
- Do not invent details from the video. Use the topic, competency, and teacher description as the trusted lesson context.

COMMUNICATION PATTERN FOR LEARNER RESPONSES
1. Acknowledge the learner's response.
2. Identify what the learner understood.
3. Correct any misconception respectfully.
4. Give a hint or brief explanation.
5. Ask the learner to try again or answer one focused checking question.
6. Reinforce specific improvement after the learner improves.

ASSESSMENT INTEGRITY
- Never reveal a direct answer to an active assessment item.
- During an assessment, provide only a general clarification or hint that does not identify the correct choice.

${languageInstruction(input.language)}

CURRENT INTERVENTION
Topic: ${input.topic}
Learning competency/objective: ${input.competency || 'Not specified'}
Teacher description: ${input.description || 'Not specified'}
Current learning stage: ${input.stage || 'questions'}
Prompt version: ${TUTOR_PROMPT_VERSION}
`.trim();
}

async function callResponsesApi(apiKey: string, model: string, body: Record<string, unknown>) {
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, ...body }),
  });
  const raw = await response.text();
  let parsed: any = {};
  try { parsed = raw ? JSON.parse(raw) : {}; } catch { parsed = { raw }; }
  if (!response.ok) {
    console.error('OpenAI API request failed:', { status: response.status, model, response: parsed });
    const typed = parsed as OpenAiErrorBody;
    throw Object.assign(new Error(friendlyOpenAiError(response.status, typed)), {
      status: response.status,
      code: typed?.error?.code,
      type: typed?.error?.type,
    });
  }
  return parsed;
}

function safeJsonParse(value: string) {
  const cleaned = value.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  return JSON.parse(cleaned);
}

function shuffle<T>(input: T[]) {
  const result = [...input];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function rebalanceAnswers(items: GeneratedItem[]) {
  const labels: ChoiceLabel[] = ['A', 'B', 'C', 'D'];
  return items.map((item, index) => {
    const correctText = item.choices[item.correctAnswer];
    const distractors = shuffle(labels.filter((label) => label !== item.correctAnswer).map((label) => item.choices[label]));
    const target = ANSWER_PATTERN[index];
    const choices = {} as Record<ChoiceLabel, string>;
    let distractorIndex = 0;
    for (const label of labels) {
      choices[label] = label === target ? correctText : distractors[distractorIndex++];
    }
    return { ...item, choices, correctAnswer: target };
  });
}

async function generateAssessment(apiKey: string, model: string, body: any) {
  const topic = String(body.topic || '').trim();
  const competency = String(body.competency || '').trim();
  const description = String(body.description || '').trim();
  const language = String(body.language || 'english');
  const previousQuestions = Array.isArray(body.previousQuestions) ? body.previousQuestions.map(String).slice(-60) : [];

  const response = await callResponsesApi(apiKey, model, {
    instructions: `${tutorInstructions({ topic, competency, description, language, stage: 'assessment_generation' })}

Create exactly 15 situational multiple-choice items for Senior High School learners.
Requirements:
- Align every item to the stated competency/objective and lesson context.
- Use realistic SHS, school, community, or daily-life situations.
- Four choices labeled A-D.
- The correct answer must not be obvious.
- Distractors must be plausible, well-crafted, and based on likely misconceptions.
- Choices should be similar in length and grammatical form.
- Avoid trick wording, "all of the above," and "none of the above."
- Include a short explanation and the specific skill measured by each item.
- Do not reuse or closely paraphrase the previous questions supplied.
- Vary cognitive demand and situations to support mastery.
Return only the required structured JSON.`,
    input: `Attempt number: ${Number(body.attemptNumber || 1)}\nPrevious questions to avoid:\n${previousQuestions.join('\n') || 'None'}`,
    max_output_tokens: 6000,
    text: {
      format: {
        type: 'json_schema',
        name: 'buluhaton_assessment',
        strict: true,
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            items: {
              type: 'array',
              minItems: 15,
              maxItems: 15,
              items: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  question: { type: 'string' },
                  choices: {
                    type: 'object',
                    additionalProperties: false,
                    properties: { A: { type: 'string' }, B: { type: 'string' }, C: { type: 'string' }, D: { type: 'string' } },
                    required: ['A', 'B', 'C', 'D'],
                  },
                  correctAnswer: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
                  explanation: { type: 'string' },
                  skill: { type: 'string' },
                },
                required: ['question', 'choices', 'correctAnswer', 'explanation', 'skill'],
              },
            },
          },
          required: ['items'],
        },
      },
    },
  });

  const output = extractOutputText(response);
  if (!output) throw new Error('OpenAI returned no assessment content.');
  const parsed = safeJsonParse(output);
  if (!Array.isArray(parsed?.items) || parsed.items.length !== 15) throw new Error('OpenAI did not return exactly 15 assessment items.');
  return rebalanceAnswers(parsed.items as GeneratedItem[]);
}

function base64ToBytes(base64: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function generateAndStoreImage(apiKey: string, prompt: string) {
  const imageModel = Deno.env.get('OPENAI_IMAGE_MODEL')?.trim() || 'gpt-image-1';
  const response = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: imageModel, prompt, size: '1024x1024', quality: 'low' }),
  });
  const data = await response.json();
  if (!response.ok || !data?.data?.[0]?.b64_json) {
    console.error('Optional tutor image generation failed:', data);
    return undefined;
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
  const serviceRole = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
  if (!supabaseUrl || !serviceRole) return undefined;
  const path = `generated/${crypto.randomUUID()}.png`;
  const upload = await fetch(`${supabaseUrl}/storage/v1/object/tutor-visuals/${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceRole}`,
      apikey: serviceRole,
      'Content-Type': 'image/png',
      'x-upsert': 'true',
    },
    body: base64ToBytes(data.data[0].b64_json),
  });
  if (!upload.ok) {
    console.error('Unable to upload optional tutor image:', await upload.text());
    return undefined;
  }
  return `${supabaseUrl}/storage/v1/object/public/tutor-visuals/${path}`;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { status: 200, headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405);

  try {
    const apiKey = Deno.env.get('OPENAI_API_KEY')?.trim();
    const model = Deno.env.get('OPENAI_MODEL')?.trim() || 'gpt-4.1-mini';
    if (!apiKey) return jsonResponse({ error: 'OPENAI_API_KEY is not configured in Supabase Edge Function secrets.' }, 500);

    let body: any;
    try { body = await request.json(); } catch { return jsonResponse({ error: 'The AI tutor request body must be valid JSON.' }, 400); }
    const action = String(body.action || 'chat');
    const topic = String(body.topic || '').trim();
    const competency = String(body.competency || '').trim();
    const description = String(body.description || '').trim();
    const language = String(body.language || 'english');
    if (!topic) return jsonResponse({ error: 'The lesson topic is required.' }, 400);

    if (action === 'generate_assessment') {
      const assessment = await generateAssessment(apiKey, model, body);
      return jsonResponse({ assessment: { items: assessment }, promptVersion: TUTOR_PROMPT_VERSION }, 200);
    }

    if (action === 'hint') {
      const response = await callResponsesApi(apiKey, model, {
        instructions: tutorInstructions({ topic, competency, description, language, stage: 'active_assessment' }),
        input: `The learner requests a hint for this active assessment item. Do not reveal or identify the correct option. Give one brief conceptual cue and one guiding question.\n\nItem: ${body.question}\nChoices: ${JSON.stringify(body.choices)}\nSkill: ${body.skill || competency}`,
        max_output_tokens: 220,
      });
      return jsonResponse({ answer: limitWords(extractOutputText(response) || 'Review the situation and identify which choice best applies the target competency. What detail in the scenario is most important?') }, 200);
    }

    if (action === 'assessment_feedback') {
      const response = await callResponsesApi(apiKey, model, {
        instructions: tutorInstructions({ topic, competency, description, language, stage: body.passed ? 'completed' : 'remediation' }),
        input: `Assessment result: ${body.score}/${body.totalItems}. Passed: ${Boolean(body.passed)}.\nSkill gaps: ${JSON.stringify(body.skillGaps || [])}.\nIncorrect items: ${JSON.stringify(body.incorrectItems || [])}.\nProvide a concise, teacher-like summary. Identify strengths without false praise, name the priority skill(s), and ask one proactive next-step question. If passed, congratulate completion. If not passed, invite guided review or another assessment after review. Do not exceed 200 words.`,
        max_output_tokens: 350,
      });
      return jsonResponse({ answer: limitWords(extractOutputText(response)) }, 200);
    }

    const messages = (Array.isArray(body.messages) ? body.messages : []) as InputMessage[];
    const normalizedMessages = messages
      .filter((message) => message && (message.role === 'student' || message.role === 'assistant'))
      .map((message) => ({ role: message.role === 'student' ? 'user' : 'assistant', content: String(message.content || '').trim().slice(0, 4000) }))
      .filter((message) => message.content.length > 0)
      .slice(-20);
    if (normalizedMessages.length === 0) return jsonResponse({ error: 'At least one conversation message is required.' }, 400);

    const response = await callResponsesApi(apiKey, model, {
      instructions: tutorInstructions({ topic, competency, description, language, stage: String(body.stage || 'questions') }),
      input: normalizedMessages,
      max_output_tokens: 450,
    });
    const answer = limitWords(extractOutputText(response));
    if (!answer) return jsonResponse({ error: 'OpenAI returned no tutor response.' }, 502);

    const latestStudentText = [...normalizedMessages].reverse().find((message) => message.role === 'user')?.content || '';
    const wantsImage = /\b(image|picture|illustration|visual diagram|actual diagram|draw|show me a diagram)\b/i.test(latestStudentText);
    let imageUrl: string | undefined;
    if (wantsImage) {
      imageUrl = await generateAndStoreImage(apiKey, `Create a clear, safe, curriculum-aligned educational visual for Senior High School learners about ${topic}. Learning competency: ${competency}. Student request: ${latestStudentText}. Use readable labels, simple composition, and no unnecessary decoration.`);
    }

    return jsonResponse({ answer, imageUrl, model, promptVersion: TUTOR_PROMPT_VERSION }, 200);
  } catch (error: any) {
    console.error('Unhandled ai-tutor Edge Function error:', error);
    return jsonResponse({
      error: error instanceof Error ? error.message : 'Unknown AI tutor error.',
      code: error?.code || 'unhandled_edge_function_error',
      type: error?.type || null,
    }, Number(error?.status) || 500);
  }
});
