// The busy circle alone, large, for probe/spinner.test.tsx: does it turn on a real platform?
import { mount, View } from "nsh";
import { Spinner } from "../src/ui/controls";

mount(() => (
  <View class="flex-1 items-center justify-center bg-background" testID="spinner-probe">
    <Spinner size={120} label="工作中" />
  </View>
));
