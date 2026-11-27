// The busy circle alone, large, for probe/spinner.test.tsx: does it turn on a real platform?
import { mount, View } from "nsh";
import { Spinner } from "@/components/ui/spinner";
import { colors } from "@/lib/ui/theme";

mount(() => (
  <View class="flex-1 items-center justify-center bg-background" testID="spinner-probe">
    <Spinner side={120} tint={colors.brand} accessibilityLabel="工作中" />
  </View>
));
