export type Citation = { kind: 'brain' | 'task' | 'lead'; id: string; title: string; snippet?: string }
export type AiAction = { done?: boolean; target?: string } & (
  | { type: 'create_task'; title: string; text: string; lead?: string; due_in_days?: number }
  | { type: 'add_subtasks'; id: string; steps: string[] }
  | { type: 'comment_task' | 'comment_lead'; id: string; text: string }
  | { type: 'set_status'; id: string; status: 'todo' | 'in_progress' | 'blocked' | 'completed'; text?: string }
  | { type: 'save_to_brain'; title: string; text: string })
export type Msg = { id: number; role: 'user' | 'assistant'; content: string; mode: 'ai' | 'search'; notice: string | null; citations: Citation[]; proposals: AiAction[]; feedback: number | null; created_at: string }
export type Chat = { id: string; title: string; task_id: string | null; lead_id: string | null; user_id: string; updated_at: string }
