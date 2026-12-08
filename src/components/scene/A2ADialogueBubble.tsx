'use client';

import { useEffect, useState } from 'react';
import { Billboard, RoundedBox, Text } from '@react-three/drei';

export function A2ADialogueBubble({
  text,
  speakerLabel,
  variant = 'a2a',
}: {
  text: string;
  speakerLabel: string;
  variant?: 'a2a' | 'meeting';
}) {
  const [visibleChars, setVisibleChars] = useState(0);

  useEffect(() => {
    setVisibleChars(0);
    const interval = setInterval(() => {
      setVisibleChars((prev) => {
        if (prev >= text.length) {
          clearInterval(interval);
          return prev;
        }
        return prev + 2;
      });
    }, 28);

    return () => clearInterval(interval);
  }, [text]);

  const displayed = text.slice(0, visibleChars);
  const clipped =
    displayed.length > 96 ? `${displayed.slice(0, 96)}...` : displayed;

  return (
    <Billboard position={[0, 2.75, 0]} follow>
      <RoundedBox args={[3.4, 1.05, 0.06]} radius={0.12} smoothness={3}>
        <meshBasicMaterial
          color={variant === 'meeting' ? '#064E3B' : '#0F172A'}
          transparent
          opacity={0.92}
        />
      </RoundedBox>
      <Text
        position={[0, 0.34, 0.04]}
        fontSize={0.13}
        color={variant === 'meeting' ? '#6EE7B7' : '#FCD34D'}
        anchorX="center"
        anchorY="middle"
        maxWidth={3.1}
      >
        {speakerLabel}
      </Text>
      <Text
        position={[0, -0.08, 0.04]}
        fontSize={0.125}
        color="#F8FAFC"
        anchorX="center"
        anchorY="middle"
        maxWidth={3.05}
        lineHeight={1.25}
      >
        {clipped}
      </Text>
    </Billboard>
  );
}
