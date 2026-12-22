cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.9.1"
  sha256 arm:   "3490027c8b546b665366428790c84855da919e6dc1d970013269c194c16c645a",
         intel: "b2d3d38264583151b935946aa49775ea5379951e5ccdccaba10c458ef8fff0b4"

  url "https://github.com/reynrhq/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/reynrhq/reynr"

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
