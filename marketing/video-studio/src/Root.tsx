import { Composition, Folder } from "remotion";
import { EchostageVideo } from "./synth/EchostageVideo";
import synthData from "./synth/data.json";
import { WrappedVideo } from "./synth2/WrappedVideo";
import wrappedData from "./synth2/data.json";
import { LyingVideo } from "./synth3/LyingVideo";
import lyingData from "./synth3/data.json";
import { HelloWorld } from "./HelloWorld";
import { Logo } from "./HelloWorld/Logo";
import { Title } from "./HelloWorld/Title";

// Each <Composition> is an entry in the sidebar!

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="Echostage"
        component={EchostageVideo}
        durationInFrames={Math.floor(synthData.duration * 30) - 1}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="Wrapped"
        component={WrappedVideo}
        durationInFrames={Math.round(wrappedData.duration * 30)}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="Lying"
        component={LyingVideo}
        durationInFrames={Math.round(lyingData.duration * 30)}
        fps={30}
        width={1080}
        height={1920}
      />
      <Folder name="Elements">
        <Composition
          id="Logo"
          component={Logo}
          durationInFrames={150}
          fps={30}
          width={1920}
          height={1080}
          defaultProps={{
            logoColor1: "#91EAE4",
            logoColor2: "#86A8E7",
          }}
        />
        <Composition
          id="Title"
          component={Title}
          durationInFrames={115}
          fps={30}
          width={1920}
          height={1080}
          defaultProps={{
            titleText: "Welcome to Remotion",
            titleColor: "#000000",
          }}
        />
      </Folder>
      <Composition
        // You can take the "id" to render a video:
        // bunx remotion render HelloWorld
        id="HelloWorld"
        component={HelloWorld}
        durationInFrames={150}
        fps={30}
        width={1920}
        height={1080}
        // You can override these props for each render:
        // https://www.remotion.dev/docs/parametrized-rendering
        defaultProps={{
          titleText: "Welcome to Remotion",
          titleColor: "#000000",
        }}
      />

    </>
  );
};
