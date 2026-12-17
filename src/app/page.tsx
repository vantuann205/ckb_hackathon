import React from 'react';
import { HeroSection } from '@/components/HeroSection';
import { ProofMarquee } from '@/components/ProofMarquee';
import { ArchitectureSection } from '@/components/ArchitectureSection';
import { RoadmapSection } from '@/components/RoadmapSection';
import { EconomicsSection } from '@/components/EconomicsSection';
import { CommunityHostsSection } from '@/components/CommunityHostsSection';
import { LaunchCtaSection } from '@/components/LaunchCtaSection';

export default function HomePage() {
  return (
    <>
      <HeroSection />
      <ProofMarquee />
      <ArchitectureSection />
      <RoadmapSection />
      <EconomicsSection />
      <CommunityHostsSection />
      <LaunchCtaSection />
    </>
  );
}
