// The Usage tab on its own, for probe/usage.test.tsx: `nsh test` cannot press the system tab bar, so this
// opens on the tab inside the app's navigation page (the pairing screen first, as in App.tsx). Not shipped.
import "../src/shim";
import { computed, mount, setColorScheme, View } from "nsh";
import { createNavStack, NavPage, NavStack } from "nsh/base";
import { addingMac, boot, paired } from "../src/conn";
import { PairScreen } from "../src/screens/PairScreen";
import { UsageTab } from "../src/screens/UsageScreen";

const nav = createNavStack<{ name: "usage" }>([{ name: "usage" }]);

function Probe() {
  const showUsage = computed(() => Boolean(paired()) && !addingMac());
  return (
    <If when={showUsage()} else={<PairScreen />}>
      <NavStack state={nav} style={{ flex: 1 }}>
        {() => (
          <NavPage title="Usage" headerLargeTitle>
            <UsageTab />
            {/* The app sets its own appearance (Settings → Appearance); the test flips it here. */}
            <View testID="probe-light" accessibilityLabel="Light" onPress={() => setColorScheme("light")} style={{ position: "absolute", top: 0, left: 0, width: 44, height: 44 }} />
          </NavPage>
        )}
      </NavStack>
    </If>
  );
}

setColorScheme("dark");
boot();
mount(Probe);
