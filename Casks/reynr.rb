cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.6.0"
  sha256 arm:   "147db4913c26a90fe047172d6c66274657f4bcbaeebfbc19e91ba9437860c589",
         intel: "996671da8888e90716cc8da49982c23b4be7ee4718a6d8fe10a3d838a0138699"

  url "https://github.com/dev-aiden/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/dev-aiden/reynr"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Reynr.app"

  zap trash: [
    "~/.reynr",
    "~/Library/Application Support/dev.aiden.reynr",
    "~/Library/Caches/dev.aiden.reynr",
    "~/Library/Preferences/dev.aiden.reynr.plist",
  ]
end
