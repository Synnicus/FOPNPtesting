import React, { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import type { BestiaryTemplate } from '@/context/types';
import { BUILT_IN_BESTIARY } from '@/data/bestiary';
import BestiaryScreen from './(tabs)/bestiary';

const CAMPAIGN_TAG_ID = 'browser-campaign-bestiary-identity';
const CUSTOM_TEMPLATE_ID = 'browser-campaign-bestiary-custom';

export default function BestiaryIdentityTestScreen() {
  const app = useApp();
  const seeded = useRef(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || !__DEV__ || !app.loaded || seeded.current) return;
    seeded.current = true;

    const mutant = BUILT_IN_BESTIARY.find(template => template.id === 'floater');
    if (!mutant) throw new Error('Bestiary identity browser test requires the built-in Floater template.');

    const customTemplate: BestiaryTemplate = {
      ...mutant,
      id: CUSTOM_TEMPLATE_ID,
      name: 'Campaign Floater',
      category: 'custom',
      race: undefined,
      raceTags: [CAMPAIGN_TAG_ID],
      isCustom: true,
    };
    app.saveCampaignRaceTags([{ id: CAMPAIGN_TAG_ID, label: 'Campaign Identity' }]);
    app.addCustomBestiaryTemplate(customTemplate);
  }, [app.loaded, app.addCustomBestiaryTemplate, app.saveCampaignRaceTags]);

  if (Platform.OS !== 'web' || !__DEV__) return null;

  const ready = app.customBestiaryTemplates.some(template => template.id === CUSTOM_TEMPLATE_ID)
    && app.campaignRaceTags.some(tag => tag.id === CAMPAIGN_TAG_ID);

  return (
    <View style={{ flex: 1 }}>
      <Text testID="bestiary-identity-fixture-state" style={{ display: 'none' }}>
        {JSON.stringify({ ready })}
      </Text>
      <BestiaryScreen />
    </View>
  );
}
