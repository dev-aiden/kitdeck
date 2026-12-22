cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.8.0"
  sha256 arm:   "a6bbc4c16b7b88177636c54fcab405bac83d4e14fa64468607363d6206a4a25f",
         intel: "a5397bbf549b425f7738c7744e39a6790ff375f3265aa91c9efbc299cf2b6683"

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
