const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type InputMessage = { role: 'student' | 'assistant'; content: string };

function extractOutputText(data: any): string {
  if (typeof data?.output_text === 'string') return data.output_text;
  const parts: string[] = [];
  for (const item of data?.output ?? []) {
    for (const content of item?.content ?? []) {
      if (content?.type === 'output_text' && typeof content?.text === 'string') parts.push(content.text);
    }
  }
  return parts.join('\n').trim();
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const apiKey = Deno.env.get('OPENAI_API_KEY');
    if (!apiKey) throw new Error('OPENAI_API_KEY is not configured in Supabase Edge Function secrets.');

    const body = await request.json();
    const topic = String(body?.topic || '').trim();
    const competency = String(body?.competency || '').trim();
    const description = String(body?.description || '').trim();
    const messages = (Array.isArray(body?.messages) ? body.messages : []) as InputMessage[];

    if (!topic || messages.length === 0) throw new Error('The lesson topic and conversation messages are required.');

    const input = messages.slice(-20).map((message) => ({
      role: message.role === 'student' ? 'user' : 'assistant',
      content: String(message.content || '').slice(0, 4000),
    }));

    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: Deno.env.get('OPENAI_MODEL') || 'gpt-5.6-luna',
        instructions: `You are Buluhaton AI, a supportive tutor for Senior High School learners. Stay focused on the assigned lesson. Use clear, age-appropriate language, concise explanations, and step-by-step examples. Encourage understanding instead of simply giving answers to graded assessments. Politely redirect unrelated requests.\n\nLesson topic: ${topic}\nCompetency: ${competency}\nTeacher description: ${description}`,
        input,
        max_output_tokens: 650,
      }),
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || 'OpenAI request failed.');
    const answer = extractOutputText(data);
    if (!answer) throw new Error('OpenAI returned no tutor response.');

    return new Response(JSON.stringify({ answer }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown AI tutor error.' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    });
  }
});
