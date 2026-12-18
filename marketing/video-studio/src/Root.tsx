import { Composition, Folder } from "remotion";
import { EchostageVideo } from "./synth/EchostageVideo";
import synthData from "./synth/data.json";
import { WrappedVideo } from "./synth2/WrappedVideo";
import wrappedData from "./synth2/data.json";
import { LyingVideo } from "./synth3/LyingVideo";
import lyingData from "./synth3/data.json";
import { IntroVideo } from "./synth4/IntroVideo";
import introHook from "./synth4/data_hook.json";
import introStraight from "./synth4/data_straight.json";
import { TicketsVideo } from "./synth5/TicketsVideo";
import ticketsData from "./synth5/data.json";
import { TwofacedVideo } from "./synth6/TwofacedVideo";
import twofacedData from "./synth6/data.json";
import { HouseVideo, type HouseData } from "./synth7/HouseVideo";
import houseData from "./synth7/data.json";
import bucketData from "./synth8/data.json";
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
      <Composition
        id="IntroHook"
        component={IntroVideo}
        durationInFrames={Math.round(introHook.duration * 30)}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ data: introHook }}
      />
      <Composition
        id="IntroStraight"
        component={IntroVideo}
        durationInFrames={Math.round(introStraight.duration * 30)}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ data: introStraight, title: "who i am & why i'm doing this" }}
      />
      <Composition
        id="Tickets"
        component={TicketsVideo}
        durationInFrames={Math.round(ticketsData.duration * 30)}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ data: ticketsData, title: "why are concert tickets so expensive?" }}
      />
      <Composition
        id="Twofaced"
        component={TwofacedVideo}
        durationInFrames={Math.round(twofacedData.duration * 30)}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ data: twofacedData, title: "the duo every kettama fan needs to hear" }}
      />
      <Composition
        id="House"
        component={HouseVideo}
        durationInFrames={Math.round(houseData.duration * 30)}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ data: houseData, title: "which house music are you?" }}
      />
      <Composition
        id="Bucket"
        component={HouseVideo}
        durationInFrames={Math.round(bucketData.duration * 30)}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ data: bucketData as HouseData, title: "your concert bucket list, ranked" }}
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
