const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type InputMessage = {
  role: 'student' | 'assistant';
  content: string;
};

type OpenAiErrorBody = {
  error?: {
    message?: string;
    code?: string | null;
    type?: string | null;
  };
};

function jsonResponse(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

function extractOutputText(data: any): string {
  if (typeof data?.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }

  const parts: string[] = [];
  for (const item of data?.output ?? []) {
    for (const content of item?.content ?? []) {
      if (content?.type === 'output_text' && typeof content?.text === 'string') {
        parts.push(content.text);
      }
    }
  }

  return parts.join('\n').trim();
}

function friendlyOpenAiError(status: number, body: OpenAiErrorBody): string {
  const original = body?.error?.message?.trim();

  if (status === 401) {
    return 'The OpenAI API key configured in Supabase is invalid. Update OPENAI_API_KEY and redeploy the ai-tutor function.';
  }

  if (status === 429) {
    return original || 'The OpenAI API has no available quota or is temporarily rate-limited. Check API billing and usage.';
  }

  if (body?.error?.code === 'model_not_found') {
    return 'The configured OpenAI model is unavailable. Set OPENAI_MODEL to gpt-4.1-mini or gpt-5-mini, then redeploy.';
  }

  return original || `OpenAI returned HTTP ${status}.`;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  try {
    const apiKey = Deno.env.get('OPENAI_API_KEY')?.trim();
    const model = Deno.env.get('OPENAI_MODEL')?.trim() || 'gpt-4.1-mini';

    if (!apiKey) {
      console.error('OPENAI_API_KEY is missing from Edge Function secrets.');
      return jsonResponse({
        error: 'OPENAI_API_KEY is not configured in Supabase Edge Function secrets.',
        code: 'missing_openai_api_key',
      }, 500);
    }

    let body: any;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'The AI tutor request body must be valid JSON.' }, 400);
    }

    const topic = String(body?.topic || '').trim();
    const competency = String(body?.competency || '').trim();
    const description = String(body?.description || '').trim();
    const messages = (Array.isArray(body?.messages) ? body.messages : []) as InputMessage[];

    if (!topic) {
      return jsonResponse({ error: 'The lesson topic is required.' }, 400);
    }

    const normalizedMessages = messages
      .filter((message) => message && (message.role === 'student' || message.role === 'assistant'))
      .map((message) => ({
        role: message.role === 'student' ? 'user' : 'assistant',
        content: String(message.content || '').trim().slice(0, 4000),
      }))
      .filter((message) => message.content.length > 0)
      .slice(-20);

    if (normalizedMessages.length === 0) {
      return jsonResponse({ error: 'At least one conversation message is required.' }, 400);
    }

    const openAiResponse = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        instructions: [
          'You are Buluhaton AI, a supportive AI tutor for Senior High School learners.',
          'Stay focused on the assigned lesson and use clear, age-appropriate language.',
          'Give concise explanations and step-by-step examples when useful.',
          'Encourage understanding instead of simply giving answers to graded assessments.',
          'Politely redirect unrelated requests back to the lesson.',
          `Lesson topic: ${topic}`,
          `Competency: ${competency || 'Not specified'}`,
          `Teacher description: ${description || 'Not specified'}`,
        ].join('\n'),
        input: normalizedMessages,
        max_output_tokens: 700,
      }),
    });

    const rawBody = await openAiResponse.text();
    let responseBody: any = {};

    try {
      responseBody = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      responseBody = { raw: rawBody };
    }

    if (!openAiResponse.ok) {
      console.error('OpenAI API request failed:', {
        status: openAiResponse.status,
        model,
        response: responseBody,
      });

      const typedBody = responseBody as OpenAiErrorBody;
      return jsonResponse({
        error: friendlyOpenAiError(openAiResponse.status, typedBody),
        code: typedBody?.error?.code ?? null,
        type: typedBody?.error?.type ?? null,
        upstream_status: openAiResponse.status,
      }, openAiResponse.status);
    }

    const answer = extractOutputText(responseBody);
    if (!answer) {
      console.error('OpenAI returned no output text:', responseBody);
      return jsonResponse({
        error: 'OpenAI returned no tutor response. Please try again.',
        code: 'empty_openai_response',
      }, 502);
    }

    return jsonResponse({ answer, model }, 200);
  } catch (error) {
    console.error('Unhandled ai-tutor Edge Function error:', error);
    return jsonResponse({
      error: error instanceof Error ? error.message : 'Unknown AI tutor error.',
      code: 'unhandled_edge_function_error',
    }, 500);
  }
});
