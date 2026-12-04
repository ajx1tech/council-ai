import type { DomainPack, PackId } from "@/lib/contracts";
import { healthcareOpsPack } from "./healthcare-ops";
import { publicPolicyPack } from "./public-policy";
import { supplyChainPack } from "./supply-chain";

export const PACKS: Record<PackId, DomainPack> = {
  "public-policy": publicPolicyPack,
  "healthcare-ops": healthcareOpsPack,
  "supply-chain": supplyChainPack,
};

export const PACK_LIST: DomainPack[] = [
  publicPolicyPack,
  healthcareOpsPack,
  supplyChainPack,
];

export function getPack(id: PackId): DomainPack {
  const pack = PACKS[id];
  if (!pack) {
    throw new Error(`Unknown domain pack: ${String(id)}`);
  }
  return pack;
}
