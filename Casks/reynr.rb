cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.7.0"
  sha256 arm:   "797e2c1df29c594f307dd5a13e45c20a7ffb881fce01e4bb7b0084c879602701",
         intel: "5e775b6854bac145b3946c69625decb38d7815ac6dc75eecebe6c638ad40a7d6"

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
