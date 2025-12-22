export type CallRow = {
  id: string;
  cad_number: string | null;
  agency: string | null;
  call_type_original: string | null;
  call_type_original_desc: string | null;
  call_type_original_notes: string | null;
  call_type_final: string | null;
  call_type_final_desc: string | null;
  call_type_final_notes: string | null;
  priority_original: string | null;
  priority_final: string | null;
  disposition: string | null;
  onview_flag: string | null;
  sensitive_call: boolean | null;
  intersection_name: string | null;
  intersection_id: number | null;
  intersection_point: any | null; // { type: "Point", coordinates: [lng, lat] }
  supervisor_district: number | null;
  analysis_neighborhood: string | null;
  police_district: string | null;
  call_last_updated_at: string | null;
  received_datetime: string | null;
  dispatch_datetime: string | null;
  close_datetime: string | null;
  llm_headline?: string | null;
  llm_summary?: string | null;
  llm_model?: string | null;
  llm_updated_at?: string | null;
  llm_error?: string | null;
  discord_posted_at?: string | null;
};


