import React, { useEffect, useRef, useState } from 'react';
import { Image as NativeImage, View } from 'react-native';
import Svg, {
  Circle,
  G,
  Image as SvgImage,
  Line,
  Mask,
  Path,
  Rect,
  Text as SvgText,
} from 'react-native-svg';
import type { CampaignMap } from '@/context/types';
import { supportsThemeTint } from '@/data/markerTint';
import {
  campaignMapPngFilename,
  campaignMapPngOutputSize,
  decodeCampaignMapPngBase64,
} from '@/data/campaignMapPng';

type ExportColors = {
  background: string;
  foreground: string;
  primary: string;
};

function MapSymbol({ iconId, size, color }: { iconId?: string; size: number; color: string }) {
  const transform = `translate(${-size / 2} ${-size / 2}) scale(${size / 24})`;
  const common = { stroke: color, strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };

  let symbol: React.ReactNode;
  switch (iconId) {
    case 'town':
      symbol = <><Path d="M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-6h4v6" {...common} /></>;
      break;
    case 'camp':
      symbol = <><Path d="M3 19 12 5l9 14H3ZM12 5v15M7 12h10" {...common} /></>;
      break;
    case 'vault':
      symbol = <><Circle cx="12" cy="12" r="7" {...common} /><Circle cx="12" cy="12" r="2.6" {...common} />
        <Path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1" {...common} /></>;
      break;
    case 'cave':
      symbol = <><Path d="M3 20V15c0-5 4-10 9-10s9 5 9 10v5H3Z" {...common} />
        <Path d="M8 20v-4c0-2.2 1.8-4 4-4s4 1.8 4 4v4" {...common} /></>;
      break;
    case 'bridge':
      symbol = <><Path d="M3 8h18M5 8v11M19 8v11M5 19h14M7 8c0 5 2.2 8 5 8s5-3 5-8" {...common} />
        <Line x1="9" y1="8" x2="9" y2="11" {...common} /><Line x1="15" y1="8" x2="15" y2="11" {...common} /></>;
      break;
    case 'party':
      symbol = <><Circle cx="12" cy="7" r="3" {...common} /><Path d="M5.5 21v-2.5a6.5 6.5 0 0 1 13 0V21M12 13v8M5.5 16h13" {...common} /></>;
      break;
    case 'city':
    default:
      symbol = <><Path d="M3 20V9l5-3v14M8 20V4l7 3v13M15 20V10l6-3v13M5 11h1M5 14h1M11 9h1M11 12h1M11 15h1M18 12h1M18 15h1" {...common} /></>;
  }

  return <G transform={transform}>{symbol}</G>;
}

export default function CampaignMapPngExporter({
  map,
  colors,
  onPngReady,
  onError,
}: {
  map: CampaignMap;
  colors: ExportColors;
  onPngReady: (filename: string, bytes: Uint8Array) => void | Promise<void>;
  onError: (message: string) => void;
}) {
  const svgRef = useRef<Svg>(null);
  const captured = useRef(false);
  const loadedKeys = useRef(new Set<string>());
  const [loadedCount, setLoadedCount] = useState(0);
  const [detectedSize, setDetectedSize] = useState<{ width: number; height: number } | null>(null);
  const [dimensionLookupComplete, setDimensionLookupComplete] = useState(
    !map.imageDataUri || (!!map.imageWidth && !!map.imageHeight),
  );
  const { width, height } = campaignMapPngOutputSize(map, detectedSize);
  const customIcons = map.markerIcons ?? [];
  const expectedImageCount = (map.imageDataUri ? 1 : 0) + map.locations.filter(location =>
    customIcons.some(icon => icon.id === location.iconId),
  ).length;

  const markImageLoaded = (key: string) => {
    if (loadedKeys.current.has(key)) return;
    loadedKeys.current.add(key);
    setLoadedCount(loadedKeys.current.size);
  };

  useEffect(() => {
    if (!map.imageDataUri || (map.imageWidth && map.imageHeight)) {
      setDetectedSize(null);
      setDimensionLookupComplete(true);
      return;
    }
    let active = true;
    setDimensionLookupComplete(false);
    NativeImage.getSize(
      map.imageDataUri,
      (imageWidth, imageHeight) => {
        if (!active) return;
        setDetectedSize({ width: imageWidth, height: imageHeight });
        setDimensionLookupComplete(true);
      },
      () => {
        if (!active) return;
        setDetectedSize(null);
        setDimensionLookupComplete(true);
      },
    );
    return () => { active = false; };
  }, [map.imageDataUri, map.imageHeight, map.imageWidth]);

  const capture = () => {
    if (captured.current) return;
    captured.current = true;
    try {
      const svg = svgRef.current;
      if (!svg) throw new Error('Map image export could not start.');
      svg.toDataURL(base64 => {
        if (!base64) {
          onError('Map image export failed. Please try again.');
          return;
        }
        try {
          void Promise.resolve(onPngReady(campaignMapPngFilename(map.name), decodeCampaignMapPngBase64(base64)))
            .catch(() => onError('The map PNG could not be saved.'));
        } catch {
          onError('The map PNG could not be saved.');
        }
      });
    } catch {
      onError('Map image export failed. Please try again.');
    }
  };

  useEffect(() => {
    if (!dimensionLookupComplete || loadedCount < expectedImageCount) return;
    const timer = setTimeout(capture, 120);
    return () => clearTimeout(timer);
  }, [dimensionLookupComplete, expectedImageCount, loadedCount]);

  useEffect(() => {
    if (!dimensionLookupComplete) return;
    const fallback = setTimeout(capture, 5000);
    return () => clearTimeout(fallback);
  }, [dimensionLookupComplete]);

  const baseMarkerSize = Math.max(48, Math.min(150, width * 0.055));
  const labelFontSize = Math.max(14, Math.min(36, width * 0.018));

  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, opacity: 0 }}>
      <Svg ref={svgRef} width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <Rect x={0} y={0} width={width} height={height} fill={colors.background} />
        {map.imageDataUri ? (
          <SvgImage
            href={map.imageDataUri}
            x={0}
            y={0}
            width={width}
            height={height}
            preserveAspectRatio="none"
            onLoad={() => markImageLoaded('map-background')}
          />
        ) : null}
        {map.locations.map((location, index) => {
          const customIcon = customIcons.find(icon => icon.id === location.iconId);
          const tintCustomIcon = !!customIcon && map.tintMarkersToTheme === true
            && supportsThemeTint(customIcon.imageDataUri);
          const x = location.x * width;
          const y = location.y * height;
          const iconSize = baseMarkerSize * 0.44;
          const labelText = location.name || 'Location';
          const padding = labelFontSize * 0.65;
          const labelWidth = Math.min(width - 16, Math.max(baseMarkerSize, labelText.length * labelFontSize * 0.62 + padding * 2));
          const fittedFontSize = Math.min(labelFontSize, (labelWidth - padding * 2) / Math.max(1, labelText.length * 0.62));
          const labelHeight = fittedFontSize * 1.65;
          const labelY = y + baseMarkerSize * 0.57;
          const customImageKey = `marker-${index}`;

          return (
            <G key={location.id}>
              <Path
                d={`M ${x - baseMarkerSize * 0.15} ${y + baseMarkerSize * 0.19} L ${x} ${y + baseMarkerSize * 0.48} L ${x + baseMarkerSize * 0.15} ${y + baseMarkerSize * 0.19} Z`}
                fill={colors.primary}
              />
              <Circle
                cx={x}
                cy={y}
                r={baseMarkerSize * 0.31}
                fill={colors.background}
                stroke={colors.primary}
                strokeWidth={Math.max(2, baseMarkerSize * 0.045)}
              />
              {customIcon ? (
                tintCustomIcon ? (
                  <>
                    <Mask
                      id={`campaign-marker-mask-${index}`}
                      x={x - iconSize / 2}
                      y={y - iconSize / 2}
                      width={iconSize}
                      height={iconSize}
                      maskUnits="userSpaceOnUse"
                      maskContentUnits="userSpaceOnUse"
                      maskType="alpha"
                    >
                      <SvgImage
                        href={customIcon.imageDataUri}
                        x={x - iconSize / 2}
                        y={y - iconSize / 2}
                        width={iconSize}
                        height={iconSize}
                        preserveAspectRatio="xMidYMid meet"
                        onLoad={() => markImageLoaded(customImageKey)}
                      />
                    </Mask>
                    <Rect
                      x={x - iconSize / 2}
                      y={y - iconSize / 2}
                      width={iconSize}
                      height={iconSize}
                      fill={colors.primary}
                      mask={`url(#campaign-marker-mask-${index})`}
                    />
                  </>
                ) : (
                  <SvgImage
                    href={customIcon.imageDataUri}
                    x={x - iconSize / 2}
                    y={y - iconSize / 2}
                    width={iconSize}
                    height={iconSize}
                    preserveAspectRatio="xMidYMid meet"
                    onLoad={() => markImageLoaded(customImageKey)}
                  />
                )
              ) : (
                <MapSymbol iconId={location.iconId} size={iconSize} color={colors.primary} />
              )}
              <Rect
                x={x - labelWidth / 2}
                y={labelY}
                width={labelWidth}
                height={labelHeight}
                rx={labelHeight * 0.32}
                fill={colors.background}
                opacity={0.92}
                stroke={colors.primary}
                strokeWidth={Math.max(1.5, labelFontSize * 0.07)}
              />
              <SvgText
                x={x}
                y={labelY + labelHeight * 0.68}
                textAnchor="middle"
                fontSize={fittedFontSize}
                fontWeight="700"
                fill={colors.foreground}
              >
                {labelText}
              </SvgText>
            </G>
          );
        })}
      </Svg>
    </View>
  );
}
