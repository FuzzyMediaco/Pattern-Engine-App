export const plans = [
  {id:'claude-maker', provider:'anthropic', name:'Maker', chargeCents:1199, allowanceCents:599},
  {id:'claude-studio', provider:'anthropic', name:'Studio', chargeCents:2999, allowanceCents:1499},
  {id:'claude-pro', provider:'anthropic', name:'Pro', chargeCents:9999, allowanceCents:4999},
  {id:'openai-maker', provider:'openai', name:'Maker', chargeCents:999, allowanceCents:499},
  {id:'openai-studio', provider:'openai', name:'Studio', chargeCents:2499, allowanceCents:1249},
  {id:'openai-pro', provider:'openai', name:'Pro', chargeCents:7999, allowanceCents:3999},
] as const satisfies readonly {
  id:string;
  provider:'anthropic'|'openai';
  name:string;
  chargeCents:number;
  allowanceCents:number;
}[];

export type StudioPlan = typeof plans[number];
export type PlanId = StudioPlan['id'];
export const findPlan = (id:string) => plans.find(plan=>plan.id===id);

export interface StudioAccount {
  email: string;
  role: 'owner'|'member';
  complimentary: boolean;
  plans: PlanId[];
}
export interface StudioSession {
  required: boolean;
  account: StudioAccount | null;
  workspaceId?: string;
  legacyWorkspace?: boolean;
  checkoutAvailable: boolean;
}
export interface OwnerDashboard {
  totalAccounts:number;
  spending:{settledMicroUsd:number;heldMicroUsd:number};
  revenueCents:number;
  members:StudioAccount[];
  nextCursor?:string;
}
